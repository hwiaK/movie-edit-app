// Original sticker artwork for Movie Edit App (hand-written SVG, free to use).
import fluent from './stickers3d.json';

/** 3D stickers: Microsoft Fluent Emoji (MIT licence), see scripts/fetch-stickers.py */
export interface Sticker3d { id: string; ch: string; name: string; group: string; data: string }
export const STICKERS_3D = fluent as Sticker3d[];
export const STICKER_3D_GROUPS = [...new Set(STICKERS_3D.map((x) => x.group))];
const by3d = new Map(STICKERS_3D.map((x) => [x.id, x]));
export const stickerName = (id: string) => by3d.get(id)?.name ?? STICKERS.find((x) => x.id === id)?.name ?? '스티커';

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
  { id: 'star-gold', name: '별', group: '강조', svg: svg(star(100, 104, 86, '#ffd43b')) },
  { id: 'stars-trio', name: '반짝 별', group: '강조', svg: svg(star(70, 120, 56, '#ffe066') + star(150, 60, 36, '#ff9ecb') + star(158, 150, 24, '#8ce99a')) },
  { id: 'heart-red', name: '하트', group: '강조', svg: svg(heart('#ff4d6d')) },
  { id: 'heart-pink', name: '분홍 하트', group: '강조', svg: svg(heart('#ff9ecb')) },
  {
    id: 'sparkle', name: '반짝', group: '강조',
    svg: svg(`<path d="M100 10 C108 70 130 92 190 100 C130 108 108 130 100 190 C92 130 70 108 10 100 C70 92 92 70 100 10Z" fill="#fff6bf" stroke="#2b2140" stroke-width="6" stroke-linejoin="round"/><path d="M160 20 C163 38 170 44 186 46 C170 49 163 56 160 72 C157 56 150 49 134 46 C150 44 157 38 160 20Z" fill="#a5d8ff" stroke="#2b2140" stroke-width="4"/>`),
  },
  {
    id: 'burst', name: '팡!', group: '강조',
    svg: svg(`<polygon points="100,8 118,62 172,30 142,82 196,100 142,118 172,170 118,138 100,192 82,138 28,170 58,118 4,100 58,82 28,30 82,62" fill="#ff922b" stroke="#2b2140" stroke-width="6" stroke-linejoin="round"/><text x="100" y="118" text-anchor="middle" font-family="Arial Black, Impact, sans-serif" font-size="46" font-weight="900" fill="#fff">WOW</text>`),
  },
  {
    id: 'arrow-right', name: '화살표', group: '강조',
    svg: svg(`<path d="M20 80 H120 V40 L186 100 L120 160 V120 H20Z" fill="#4dabf7" stroke="#2b2140" stroke-width="8" stroke-linejoin="round"/>`),
  },
  {
    id: 'arrow-curve', name: '휘어진 화살표', group: '강조',
    svg: svg(`<path d="M30 160 C40 80 100 50 150 60" stroke="#2b2140" stroke-width="22" fill="none" stroke-linecap="round"/><path d="M30 160 C40 80 100 50 150 60" stroke="#ff6b6b" stroke-width="12" fill="none" stroke-linecap="round"/><path d="M134 30 L184 62 L130 92Z" fill="#ff6b6b" stroke="#2b2140" stroke-width="6" stroke-linejoin="round"/>`),
  },
  {
    id: 'circle-mark', name: '동그라미 강조', group: '강조',
    svg: svg(`<ellipse cx="100" cy="100" rx="84" ry="62" fill="none" stroke="#ff3b3b" stroke-width="10" transform="rotate(-8 100 100)"/><path d="M30 80 C40 40 150 30 176 76" stroke="#ff3b3b" stroke-width="8" fill="none" stroke-linecap="round"/>`),
  },
  { id: 'face-smile', name: '웃음', group: '표정', svg: face('#ffd43b', `<path d="M64 120 q36 36 72 0" stroke="#2b2140" stroke-width="8" fill="none" stroke-linecap="round"/>`) },
  { id: 'face-love', name: '반함', group: '표정', svg: face('#ffc9de', `<path d="M70 124 q30 26 60 0" stroke="#2b2140" stroke-width="8" fill="#fff" stroke-linecap="round"/>`, 'hearts') },
  { id: 'face-lol', name: '빵터짐', group: '표정', svg: face('#ffe066', `<path d="M58 112 H142 Q138 160 100 160 Q62 160 58 112Z" fill="#2b2140"/><path d="M78 140 Q100 128 122 140 Q112 156 100 156 Q88 156 78 140Z" fill="#ff6b81"/>`, 'happy') },
  { id: 'face-wow', name: '놀람', group: '표정', svg: face('#a5d8ff', `<ellipse cx="100" cy="134" rx="16" ry="20" fill="#2b2140"/>`) },
  { id: 'face-cool', name: '쿨', group: '표정', svg: svg(`<circle cx="100" cy="100" r="82" fill="#b2f2bb" stroke="#2b2140" stroke-width="8"/><path d="M40 72 H160 V84 Q156 110 128 108 Q108 106 104 84 H96 Q92 106 72 108 Q44 110 40 84Z" fill="#2b2140"/><path d="M76 132 q26 12 48 -6" stroke="#2b2140" stroke-width="8" fill="none" stroke-linecap="round"/>`) },
  { id: 'bubble-hi', name: '안녕!', group: '말풍선', svg: bubble('안녕!', '#ffffff') },
  { id: 'bubble-omg', name: '대박', group: '말풍선', svg: bubble('대박', '#fff3bf') },
  { id: 'bubble-yum', name: '맛있다', group: '말풍선', svg: bubble('맛있다', '#ffe3e3') },
  { id: 'bubble-q', name: '???', group: '말풍선', svg: bubble('???', '#d0ebff') },
  { id: 'label-new', name: 'NEW', group: '띠·이름표', svg: label('NEW', '#ff4d6d') },
  { id: 'label-sale', name: 'SALE', group: '띠·이름표', svg: label('SALE', '#fab005', '#2b2140', 5) },
  { id: 'label-best', name: 'BEST', group: '띠·이름표', svg: label('BEST', '#7048e8') },
  { id: 'label-hot', name: 'HOT', group: '띠·이름표', svg: label('HOT', '#fd7e14') },
  { id: 'label-subscribe', name: '구독', group: '띠·이름표', svg: label('구독 ♥', '#e03131', '#fff', 0) },
  { id: 'label-like', name: '좋아요', group: '띠·이름표', svg: label('좋아요 👍', '#1c7ed6', '#fff', 0) },
  {
    id: 'cake', name: '케이크', group: '음악·놀이',
    svg: svg(`<rect x="36" y="96" width="128" height="78" rx="12" fill="#ffd8a8" stroke="#2b2140" stroke-width="7"/><path d="M36 118 q16 14 32 0 q16 14 32 0 q16 14 32 0 q16 14 32 0" fill="none" stroke="#ff8fa3" stroke-width="10"/><rect x="92" y="56" width="16" height="40" rx="4" fill="#74c0fc" stroke="#2b2140" stroke-width="5"/><path d="M100 22 q14 18 0 30 q-14 -12 0 -30Z" fill="#ffd43b" stroke="#2b2140" stroke-width="4"/>`),
  },
  {
    id: 'balloon', name: '풍선', group: '음악·놀이',
    svg: svg(`<path d="M100 140 Q96 170 110 196" stroke="#2b2140" stroke-width="4" fill="none"/><ellipse cx="100" cy="78" rx="56" ry="66" fill="#ff6b6b" stroke="#2b2140" stroke-width="7"/><path d="M92 142 L108 142 L100 132Z" fill="#ff6b6b" stroke="#2b2140" stroke-width="5"/><ellipse cx="78" cy="52" rx="10" ry="18" fill="#fff" opacity=".7"/>`),
  },
  {
    id: 'pin', name: '위치 핀', group: '여행·탈것',
    svg: svg(`<path d="M100 190 C60 130 36 104 36 72 A64 64 0 0 1 164 72 C164 104 140 130 100 190Z" fill="#ff6b6b" stroke="#2b2140" stroke-width="8" stroke-linejoin="round"/><circle cx="100" cy="72" r="24" fill="#fff" stroke="#2b2140" stroke-width="6"/>`),
  },
  {
    id: 'plane', name: '비행기', group: '여행·탈것',
    svg: svg(`<path d="M20 112 L180 40 Q196 36 188 52 L110 176 L92 124 Z" fill="#e7f5ff" stroke="#2b2140" stroke-width="7" stroke-linejoin="round"/><path d="M92 124 L180 44" stroke="#2b2140" stroke-width="6"/><path d="M20 112 L92 124" stroke="#2b2140" stroke-width="6"/>`),
  },
  {
    id: 'sun', name: '해', group: '여행·탈것',
    svg: svg(`<g stroke="#2b2140" stroke-width="6" stroke-linecap="round">${Array.from({ length: 12 }, (_, i) => {
      const a = (i * Math.PI) / 6;
      return `<line x1="${100 + 62 * Math.cos(a)}" y1="${100 + 62 * Math.sin(a)}" x2="${100 + 88 * Math.cos(a)}" y2="${100 + 88 * Math.sin(a)}"/>`;
    }).join('')}</g><circle cx="100" cy="100" r="48" fill="#ffd43b" stroke="#2b2140" stroke-width="7"/>`),
  },
  {
    id: 'camera', name: '카메라', group: '여행·탈것',
    svg: svg(`<rect x="20" y="58" width="160" height="112" rx="20" fill="#ced4da" stroke="#2b2140" stroke-width="7"/><path d="M66 58 L80 34 H120 L134 58Z" fill="#adb5bd" stroke="#2b2140" stroke-width="6" stroke-linejoin="round"/><circle cx="100" cy="114" r="36" fill="#343a40" stroke="#2b2140" stroke-width="6"/><circle cx="100" cy="114" r="18" fill="#74c0fc"/><circle cx="156" cy="80" r="7" fill="#ff6b6b"/>`),
  },
  {
    id: 'paw', name: '발바닥', group: '동물·자연',
    svg: svg(`<ellipse cx="100" cy="132" rx="46" ry="38" fill="#ffa8a8" stroke="#2b2140" stroke-width="7"/><ellipse cx="48" cy="84" rx="18" ry="24" fill="#ffa8a8" stroke="#2b2140" stroke-width="6"/><ellipse cx="80" cy="54" rx="18" ry="24" fill="#ffa8a8" stroke="#2b2140" stroke-width="6"/><ellipse cx="120" cy="54" rx="18" ry="24" fill="#ffa8a8" stroke="#2b2140" stroke-width="6"/><ellipse cx="152" cy="84" rx="18" ry="24" fill="#ffa8a8" stroke="#2b2140" stroke-width="6"/>`),
  },
  {
    id: 'dumbbell', name: '아령', group: '음악·놀이',
    svg: svg(`<rect x="60" y="88" width="80" height="24" rx="8" fill="#868e96" stroke="#2b2140" stroke-width="6"/><rect x="22" y="56" width="40" height="88" rx="10" fill="#495057" stroke="#2b2140" stroke-width="6"/><rect x="138" y="56" width="40" height="88" rx="10" fill="#495057" stroke="#2b2140" stroke-width="6"/>`),
  },
  {
    id: 'fire', name: '불꽃', group: '음악·놀이',
    svg: svg(`<path d="M100 192 C50 192 30 152 42 116 C52 86 80 76 76 34 C112 54 124 84 118 108 C130 98 136 86 134 70 C166 98 172 140 152 166 C140 184 122 192 100 192Z" fill="#ff922b" stroke="#2b2140" stroke-width="7" stroke-linejoin="round"/><path d="M100 184 C78 184 68 166 74 148 C80 132 96 128 96 108 C114 122 124 140 118 160 C126 156 130 148 130 140 C140 158 132 184 100 184Z" fill="#ffd43b"/>`),
  },
  { id: 'pen-circle', name: '손그림 동그라미', group: '손그림', svg: svg(`<path d="M112 24 C50 20 18 60 22 104 C27 158 78 182 122 174 C172 164 188 118 176 78 C164 38 120 18 74 34" fill="none" stroke="#fff" stroke-width="21" stroke-linecap="round" stroke-linejoin="round"/><path d="M112 24 C50 20 18 60 22 104 C27 158 78 182 122 174 C172 164 188 118 176 78 C164 38 120 18 74 34" fill="none" stroke="#ff3b3b" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/>`) },
  { id: 'pen-check', name: '손그림 체크', group: '손그림', svg: svg(`<path d="M28 108 L78 160 L176 36" fill="none" stroke="#fff" stroke-width="27" stroke-linecap="round" stroke-linejoin="round"/><path d="M28 108 L78 160 L176 36" fill="none" stroke="#12b886" stroke-width="18" stroke-linecap="round" stroke-linejoin="round"/>`) },
  { id: 'pen-x', name: '손그림 엑스', group: '손그림', svg: svg(`<path d="M38 38 C80 84 118 122 164 164 M162 34 C118 82 82 122 36 166" fill="none" stroke="#fff" stroke-width="27" stroke-linecap="round" stroke-linejoin="round"/><path d="M38 38 C80 84 118 122 164 164 M162 34 C118 82 82 122 36 166" fill="none" stroke="#ff3b3b" stroke-width="18" stroke-linecap="round" stroke-linejoin="round"/>`) },
  { id: 'pen-arrow', name: '손그림 화살표', group: '손그림', svg: svg(`<path d="M20 150 C60 60 120 50 172 74 M134 44 L176 76 L132 108" fill="none" stroke="#fff" stroke-width="22" stroke-linecap="round" stroke-linejoin="round"/><path d="M20 150 C60 60 120 50 172 74 M134 44 L176 76 L132 108" fill="none" stroke="#ff3b3b" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"/>`) },
  { id: 'pen-arrow-down', name: '아래 화살표', group: '손그림', svg: svg(`<path d="M100 20 C88 70 110 110 100 170 M62 132 L100 174 L138 130" fill="none" stroke="#fff" stroke-width="23" stroke-linecap="round" stroke-linejoin="round"/><path d="M100 20 C88 70 110 110 100 170 M62 132 L100 174 L138 130" fill="none" stroke="#ffd43b" stroke-width="14" stroke-linecap="round" stroke-linejoin="round"/>`) },
  { id: 'pen-arrow-loop', name: '빙글 화살표', group: '손그림', svg: svg(`<path d="M20 60 C90 20 130 70 96 100 C66 124 52 84 90 78 C140 72 160 110 168 158 M136 132 L170 164 L188 122" fill="none" stroke="#fff" stroke-width="20" stroke-linecap="round" stroke-linejoin="round"/><path d="M20 60 C90 20 130 70 96 100 C66 124 52 84 90 78 C140 72 160 110 168 158 M136 132 L170 164 L188 122" fill="none" stroke="#4dabf7" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>`) },
  { id: 'pen-underline', name: '밑줄 두 줄', group: '손그림', svg: svg(`<path d="M20 80 C140 60 260 60 380 76 M60 124 C160 108 260 108 344 120" fill="none" stroke="#fff" stroke-width="23" stroke-linecap="round" stroke-linejoin="round"/><path d="M20 80 C140 60 260 60 380 76 M60 124 C160 108 260 108 344 120" fill="none" stroke="#ff3b3b" stroke-width="14" stroke-linecap="round" stroke-linejoin="round"/>`, '0 0 400 200') },
  { id: 'pen-wave', name: '물결 밑줄', group: '손그림', svg: svg(`<path d="M16 100 Q46 50 76 100 T136 100 T196 100 T256 100 T316 100 T376 100" fill="none" stroke="#fff" stroke-width="23" stroke-linecap="round" stroke-linejoin="round"/><path d="M16 100 Q46 50 76 100 T136 100 T196 100 T256 100 T316 100 T376 100" fill="none" stroke="#ff6fa8" stroke-width="14" stroke-linecap="round" stroke-linejoin="round"/>`, '0 0 400 200') },
  { id: 'pen-star', name: '손그림 별', group: '손그림', svg: svg(`<path d="M100 20 L128 168 L22 76 L178 72 L62 172 Z" fill="none" stroke="#fff" stroke-width="20" stroke-linecap="round" stroke-linejoin="round"/><path d="M100 20 L128 168 L22 76 L178 72 L62 172 Z" fill="none" stroke="#ffd43b" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>`) },
  { id: 'pen-heart', name: '손그림 하트', group: '손그림', svg: svg(`<path d="M100 170 C20 110 14 50 58 38 C84 32 98 56 100 74 C104 50 124 30 150 40 C190 58 172 118 96 172" fill="none" stroke="#fff" stroke-width="22" stroke-linecap="round" stroke-linejoin="round"/><path d="M100 170 C20 110 14 50 58 38 C84 32 98 56 100 74 C104 50 124 30 150 40 C190 58 172 118 96 172" fill="none" stroke="#ff4f8b" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"/>`) },
  { id: 'pen-burst', name: '반짝 강조', group: '손그림', svg: svg(`<path d="M100 60 V18 M130 72 L160 40 M142 100 H186 M70 72 L40 40 M58 100 H14" fill="none" stroke="#fff" stroke-width="22" stroke-linecap="round" stroke-linejoin="round"/><path d="M100 60 V18 M130 72 L160 40 M142 100 H186 M70 72 L40 40 M58 100 H14" fill="none" stroke="#ffd43b" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"/>`) },
  { id: 'pen-box', name: '손그림 네모', group: '손그림', svg: svg(`<path d="M26 34 C140 24 260 28 376 34 C384 80 382 130 374 168 C260 176 140 172 28 166 C18 120 20 80 30 28" fill="none" stroke="#fff" stroke-width="20" stroke-linecap="round" stroke-linejoin="round"/><path d="M26 34 C140 24 260 28 376 34 C384 80 382 130 374 168 C260 176 140 172 28 166 C18 120 20 80 30 28" fill="none" stroke="#ff3b3b" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>`, '0 0 400 200') },
  { id: 'pen-scribble', name: '낙서 화남', group: '손그림', svg: svg(`<path d="M30 100 C50 30 80 160 100 70 C116 10 130 180 150 90 C160 50 170 120 184 80" fill="none" stroke="#fff" stroke-width="19" stroke-linecap="round" stroke-linejoin="round"/><path d="M30 100 C50 30 80 160 100 70 C116 10 130 180 150 90 C160 50 170 120 184 80" fill="none" stroke="#495057" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>`) },
  { id: 'hl-yellow', name: '노랑 형광펜', group: '손그림', svg: svg(`<path d="M14 70 L384 54 L388 134 L18 148 Z" fill="#ffe600" opacity=".6"/>`, '0 0 400 200') },
  { id: 'hl-pink', name: '분홍 형광펜', group: '손그림', svg: svg(`<path d="M14 62 L386 70 L380 144 L10 136 Z" fill="#ff5fa2" opacity=".55"/>`, '0 0 400 200') },
  { id: 'empty-bubble-w', name: '흰 말풍선', group: '말풍선', svg: svg(`<path d="M52 24 H348 Q384 24 384 60 V112 Q384 148 348 148 H128 L82 188 L92 148 H52 Q16 148 16 112 V60 Q16 24 52 24Z" fill="#ffffff" stroke="#2b2140" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"/>`, '0 0 400 200') },
  { id: 'empty-bubble-y', name: '노랑 말풍선', group: '말풍선', svg: svg(`<path d="M52 24 H348 Q384 24 384 60 V112 Q384 148 348 148 H128 L82 188 L92 148 H52 Q16 148 16 112 V60 Q16 24 52 24Z" fill="#ffe66b" stroke="#2b2140" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"/>`, '0 0 400 200') },
  { id: 'empty-bubble-p', name: '분홍 말풍선', group: '말풍선', svg: svg(`<path d="M52 24 H348 Q384 24 384 60 V112 Q384 148 348 148 H128 L82 188 L92 148 H52 Q16 148 16 112 V60 Q16 24 52 24Z" fill="#ffc9de" stroke="#2b2140" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"/>`, '0 0 400 200') },
  { id: 'empty-bubble-b', name: '하늘 말풍선', group: '말풍선', svg: svg(`<path d="M52 24 H348 Q384 24 384 60 V112 Q384 148 348 148 H128 L82 188 L92 148 H52 Q16 148 16 112 V60 Q16 24 52 24Z" fill="#c5e9ff" stroke="#2b2140" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"/>`, '0 0 400 200') },
  { id: 'empty-cloud', name: '생각 구름', group: '말풍선', svg: svg(`<path d="M90 142 C30 146 10 96 54 76 C50 34 112 14 142 40 C176 6 250 10 268 40 C320 18 372 52 346 88 C386 118 336 156 296 140 C262 166 206 164 190 146 C160 162 110 162 90 142Z" fill="#fff" stroke="#2b2140" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"/><circle cx="84" cy="168" r="12" fill="#fff" stroke="#2b2140" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"/><circle cx="54" cy="186" r="7" fill="#fff" stroke="#2b2140" stroke-width="5"/>`, '0 0 400 200') },
  { id: 'empty-shout', name: '외침 풍선', group: '말풍선', svg: svg(`<polygon points="60,18 112,44 158,10 196,40 246,8 276,42 340,16 338,60 392,78 348,104 384,150 318,146 300,186 244,156 206,192 170,156 112,188 100,150 34,164 54,116 8,92 56,68" fill="#fff" stroke="#2b2140" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"/>`, '0 0 400 200') },
  { id: 'ribbon-red', name: '빨간 리본띠', group: '띠·이름표', svg: svg(`<path d="M14 74 H86 V166 H14 L42 120Z" fill="#c92a2a" stroke="#2b2140" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"/><path d="M386 74 H314 V166 H386 L358 120Z" fill="#c92a2a" stroke="#2b2140" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"/><rect x="58" y="44" width="284" height="96" rx="6" fill="#ff5252" stroke="#2b2140" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"/>`, '0 0 400 200') },
  { id: 'ribbon-blue', name: '파란 리본띠', group: '띠·이름표', svg: svg(`<path d="M14 74 H86 V166 H14 L42 120Z" fill="#1864ab" stroke="#2b2140" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"/><path d="M386 74 H314 V166 H386 L358 120Z" fill="#1864ab" stroke="#2b2140" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"/><rect x="58" y="44" width="284" height="96" rx="6" fill="#4dabf7" stroke="#2b2140" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"/>`, '0 0 400 200') },
  { id: 'tape-1', name: '체크 테이프', group: '띠·이름표', svg: svg(`<g opacity=".88"><rect x="20" y="64" width="360" height="72" fill="#ffd8a8"/><path d="M20 82 H380 M20 118 H380 M60 64 V136 M100 64 V136 M140 64 V136 M180 64 V136 M220 64 V136 M260 64 V136 M300 64 V136 M340 64 V136" stroke="#ff922b" stroke-width="7" opacity=".55"/></g>`, '0 0 400 200') },
  { id: 'tape-2', name: '점 테이프', group: '띠·이름표', svg: svg(`<g opacity=".88"><rect x="20" y="64" width="360" height="72" fill="#ffc9de"/><g fill="#fff"><circle cx="44" cy="116" r="10"/><circle cx="83" cy="84" r="10"/><circle cx="122" cy="116" r="10"/><circle cx="161" cy="84" r="10"/><circle cx="200" cy="116" r="10"/><circle cx="239" cy="84" r="10"/><circle cx="278" cy="116" r="10"/><circle cx="317" cy="84" r="10"/><circle cx="356" cy="116" r="10"/></g></g>`, '0 0 400 200') },
  { id: 'tag', name: '가격표', group: '띠·이름표', svg: svg(`<path d="M20 100 L90 34 H366 Q382 34 382 50 V150 Q382 166 366 166 H90Z" fill="#ffe066" stroke="#2b2140" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"/><circle cx="92" cy="100" r="14" fill="#fff" stroke="#2b2140" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"/>`, '0 0 400 200') },
  { id: 'memo', name: '메모지', group: '띠·이름표', svg: svg(`<path d="M24 24 H176 V132 L132 176 H24Z" fill="#fff3a3" stroke="#2b2140" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"/><path d="M176 132 H132 V176Z" fill="#ffd43b" stroke="#2b2140" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"/>`) },
  { id: 'seal', name: '도장 배지', group: '띠·이름표', svg: svg(`<polygon points="174.0,100.0 186.3,117.2 168.4,128.3 173.2,148.9 152.3,152.3 148.9,173.2 128.3,168.4 117.2,186.3 100.0,174.0 82.8,186.3 71.7,168.4 51.1,173.2 47.7,152.3 26.8,148.9 31.6,128.3 13.7,117.2 26.0,100.0 13.7,82.8 31.6,71.7 26.8,51.1 47.7,47.7 51.1,26.8 71.7,31.6 82.8,13.7 100.0,26.0 117.2,13.7 128.3,31.6 148.9,26.8 152.3,47.7 173.2,51.1 168.4,71.7 186.3,82.8" fill="#ff6b6b" stroke="#2b2140" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"/><circle cx="100" cy="100" r="54" fill="#fff" stroke="#2b2140" stroke-width="5"/>`) },
];

export const STICKER_GROUPS = Array.from(new Set(STICKERS.map((s) => s.group)));

export const EMOJIS = ['😀', '😂', '🥹', '😍', '😎', '🤔', '😮', '😭', '😡', '👍', '👏', '🙏', '💪', '🔥', '✨', '🎉', '❤️', '💯', '⭐', '🌈', '☀️', '🌸', '🍕', '☕', '🎂', '🎁', '🐶', '🐱', '✈️', '📍', '📸', '🎵'];

const urlCache = new Map<string, string>();
export function stickerUrl(id: string) {
  const d3 = by3d.get(id);
  if (d3) return 'data:image/webp;base64,' + d3.data;
  let u = urlCache.get(id);
  if (!u) {
    const def = STICKERS.find((s) => s.id === id);
    if (!def) return '';
    u = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(def.svg);
    urlCache.set(id, u);
  }
  return u;
}
