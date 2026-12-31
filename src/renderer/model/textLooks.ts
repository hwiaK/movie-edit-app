// Ready-made caption and title looks. All original designs; fonts are bundled and free for commercial use.
import { TextStyle } from './types';

export interface TextPreset {
  id: string;
  name: string;
  group: string;
  style: Partial<TextStyle>;
  /** letter size used when a new text is added (a look put on an existing text keeps that text's size) */
  size?: number;
}

const F = {
  black: '"Black Han Sans", sans-serif', dohyeon: '"Do Hyeon", sans-serif', jua: '"Jua", sans-serif', bagel: '"Bagel Fat One", sans-serif',
  pret: '"Moa Pretendard", sans-serif', wanted: '"Wanted Sans", sans-serif', line: '"LINE Seed Sans KR", sans-serif', round: '"NanumSquareRound", sans-serif',
  batang: '"Hakgyoansim Bareonbatang", serif', gowun: '"Gowun Batang", serif', maru: '"MaruBuri", serif', song: '"Song Myung", serif', hahm: '"Hahmlet", serif', flora: '"Grandiflora One", serif', diph: '"Diphylleia", serif',
  jiugae: '"Hakgyoansim Jiugae", sans-serif', ttwim: '"Hakgyoansim Ttwimteul", sans-serif', mong: '"Hakgyoansim Monggeulmonggeul", sans-serif', kossu: '"Hakgyoansim Kossuyeom", sans-serif', yeo: '"Hakgyoansim Yeohaeng", sans-serif', samul: '"Hakgyoansim Samulham", sans-serif', namu: '"Hakgyoansim Namu", sans-serif', mulg: '"Hakgyoansim Mulgyeol", sans-serif', mabeop: '"Hakgyoansim Mabeopsa", sans-serif', kkwa: '"Hakgyoansim Kkwabaegi", sans-serif',
  bom: '"Hakgyoansim Bombanghak", cursive', bunpil: '"Hakgyoansim Bunpil", cursive', butpen: '"Hakgyoansim Butpen", cursive', eun: '"Hakgyoansim Eunhasu", cursive', gaeul: '"Hakgyoansim Gaeulsopung", cursive', usan: '"Hakgyoansim Usan", cursive', tuho: '"Hakgyoansim Tuho", cursive', kkoma: '"Hakgyoansim Kkokkoma", cursive',
  euljiro: '"BM EULJIRO", sans-serif', old: '"BM Euljiro 10 years later", sans-serif', hanna: '"BM HANNA Pro", sans-serif', dot: '"Galmuri11", monospace', neo: '"NeoDunggeunmo", monospace', gasoek: '"Gasoek One", sans-serif', pen: '"Nanum Pen Script", cursive',
};
const g = (color: string, size = 0.32, strength = 2) => ({ color, size, strength });
type Look = [id: string, name: string, style: Partial<TextStyle>, size?: number];
/** looks switch the soft shadow off and use one weight unless they say otherwise */
const group = (name: string, looks: Look[]): TextPreset[] => looks.map(([id, n, style, size]) => ({ id, name: n, group: name, style: { shadow: false, bold: false, ...style }, size }));

const BASIC: TextPreset[] = ([
  ['plain', '기본', {}],
  ['outline', '외곽선', { strokeWidth: 8, strokeColor: '#111111', shadow: false }],
  ['yellow', '예능 노랑', { color: '#ffe14d', strokeWidth: 10, strokeColor: '#1b1b1b', size: 84 }],
  ['box', '박스 자막', { bgColor: '#000000', bgOpacity: 0.65, shadow: false, size: 54, bold: false }],
  ['pinkbox', '핑크 라벨', { bgColor: '#ff5c8a', bgOpacity: 1, shadow: false, size: 58 }],
  ['neon', '네온', { color: '#7dfcff', shadow: true, strokeWidth: 3, strokeColor: '#00b3ff' }],
  ['title', '큰 제목', { size: 140, letterSpacing: 2 }],
  ['serif', '감성 명조', { font: '"Noto Serif KR", "Nanum Myeongjo", Georgia, serif', bold: false, size: 76 }],
  ['mint', '민트 강조', { color: '#0f2b2a', bgColor: '#7ef0d0', bgOpacity: 1, shadow: false, size: 60 }],
  ['caption', '자막', { size: 52, bold: true, strokeWidth: 6, strokeColor: '#000000', shadow: false }],
] as Look[]).map(([id, name, style]) => ({ id, name, style, group: '기본' }));

export const TEXT_PRESETS: TextPreset[] = [
  ...BASIC,
  ...group('빛나는', [
    ['glow-love', '러브 글로우', { font: F.batang, italic: true, glow: g('#ff3d86', 0.3, 3), strokeWidth: 2.5, strokeColor: '#ff6ba6', deco: { kind: 'hearts', color: '#ff8dbb' } }, 84],
    ['glow-pink', '핑크 번짐', { font: F.pret, bold: true, glow: g('#ff2f7d', 0.35, 3), strokeWidth: 3, strokeColor: '#ff77ac' }],
    ['glow-hearts3d', '입체 하트', { font: F.jua, glow: g('#ff4f93', 0.3, 2), strokeWidth: 5, strokeColor: '#ff5c9a', deco: { kind: 'hearts3d', color: '#ff2f7d' } }, 84],
    ['glow-sky', '하늘 번짐', { font: F.round, bold: true, glow: g('#2aa8ff', 0.35, 3), strokeWidth: 3, strokeColor: '#69c4ff' }],
    ['glow-violet', '보라 번짐', { font: F.gowun, bold: true, glow: g('#9b4dff', 0.36, 3), strokeWidth: 2.5, strokeColor: '#b98aff', deco: { kind: 'sparkle', color: '#f0e2ff' } }, 80],
    ['glow-gold', '금빛 번짐', { font: F.maru, bold: true, color: '#fff6d8', glow: g('#ffb300', 0.34, 3), strokeWidth: 2, strokeColor: '#ffcf5c' }, 80],
    ['glow-mint', '민트 번짐', { font: F.line, bold: true, glow: g('#00d6a1', 0.34, 3), strokeWidth: 3, strokeColor: '#4be8c2' }],
    ['glow-fire', '불타는', { font: F.black, gradient: { colors: ['#fffbd0', '#ffd84a', '#ff8a1f'], dir: 'down' }, strokeWidth: 4, strokeColor: '#a81500', glow: g('#ff4a00', 0.42, 3) }, 96],
    ['neon-sign', '네온사인', { font: F.usan, color: '#ffe3f1', glow: g('#ff1f8f', 0.45, 4), strokeWidth: 1.5, strokeColor: '#ff7fc0', motion: { type: 'flicker', speed: 1 } }, 96],
    ['neon-line', '네온 줄글씨', { font: F.pret, bold: true, hollow: true, strokeWidth: 2.5, strokeColor: '#d9fbff', glow: g('#00c8ff', 0.4, 3) }, 96],
    ['neon-green', '형광 초록', { font: F.dohyeon, color: '#eaffd6', glow: g('#4dff00', 0.36, 3), strokeWidth: 1.5, strokeColor: '#a8ff70' }, 84],
    ['moonlight', '달빛', { font: F.song, color: '#f7fbff', glow: g('#b9d3ff', 0.5, 2), letterSpacing: 2 }, 80],
  ]),
  ...group('예능', [
    ['show-double', '두 겹 테두리', { font: F.black, color: '#ffffff', strokeWidth: 8, strokeColor: '#ff3b6b', stroke2: { color: '#ffffff', width: 8 } }, 96],
    ['show-yellow', '노랑 두 겹', { font: F.black, color: '#ffe500', strokeWidth: 9, strokeColor: '#111111', stroke2: { color: '#ffffff', width: 7 } }, 96],
    ['show-block', '빨강 입체', { font: F.jiugae, color: '#ffffff', strokeWidth: 8, strokeColor: '#e6002d', solid: { color: '#6b0016', dx: 3, dy: 5 } }, 92],
    ['show-pop', '파랑 뿅', { font: F.hanna, gradient: { colors: ['#ffffff', '#bfe9ff'], dir: 'down' }, strokeWidth: 9, strokeColor: '#0b63ff', stroke2: { color: '#ffffff', width: 6 }, solid: { color: '#062a75', dx: 0, dy: 5 } }, 96],
    ['show-orange', '주황 폭발', { font: F.samul, gradient: { colors: ['#fff27a', '#ff9a00'], dir: 'down' }, strokeWidth: 9, strokeColor: '#7a1d00', stroke2: { color: '#ffffff', width: 5 }, deco: { kind: 'ticks', color: '#ffe500' } }, 96],
    ['show-shake', '깜짝 놀람', { font: F.black, color: '#ffffff', strokeWidth: 9, strokeColor: '#000000', stroke2: { color: '#ffe500', width: 7 }, motion: { type: 'shake', speed: 1 } }, 100],
    ['show-think', '속마음', { font: F.bunpil, color: '#4a4a4a', strokeWidth: 8, strokeColor: '#ffffff' }, 80],
    ['show-gloom', '시무룩', { font: F.eun, color: '#dfe6ff', strokeWidth: 7, strokeColor: '#2b2f55', motion: { type: 'bob', speed: 0.7 } }, 84],
    ['show-angry', '버럭', { font: F.old, color: '#ff2a1a', strokeWidth: 6, strokeColor: '#ffffff', stroke2: { color: '#000000', width: 6 }, motion: { type: 'shake', speed: 1.2 } }, 104],
    ['show-green', '초록 강조', { font: F.yeo, color: '#ffffff', strokeWidth: 9, strokeColor: '#00953a', stroke2: { color: '#e9ff70', width: 5 } }, 88],
    ['show-dance', '신나는 글자', { font: F.bagel, gradient: { colors: ['#ff3d55', '#ff9d1f', '#1fc46b', '#1f8fff', '#9a4dff'], dir: 'right' }, strokeWidth: 9, strokeColor: '#ffffff', stroke2: { color: '#3a2a6b', width: 5 }, motion: { type: 'dance', speed: 1 } }, 92],
    ['show-tip', '꿀팁', { font: F.dohyeon, color: '#1d1d1d', bgColor: '#ffe14d', bgOpacity: 1, box: { shape: 'card', color2: '#1d1d1d', line: '#1d1d1d', lineWidth: 3 }, deco: { kind: 'ticks', color: '#ffe14d' } }, 72],
  ]),
  ...group('귀여운', [
    ['cute-candy', '딸기 사탕', { font: F.jua, color: '#ffffff', strokeWidth: 9, strokeColor: '#ff7eb0', stroke2: { color: '#ffffff', width: 6 } }, 88],
    ['cute-cat', '고양이', { font: F.mong, color: '#5b4636', bgColor: '#fff4e0', bgOpacity: 1, box: { shape: 'pill', line: '#5b4636', lineWidth: 3 }, deco: { kind: 'cat', color: '#ffb0b8' } }, 68],
    ['cute-bunny', '토끼', { font: F.jua, color: '#d6336c', bgColor: '#ffffff', bgOpacity: 1, box: { shape: 'pill', line: '#ffadc9', lineWidth: 4 }, deco: { kind: 'bunny', color: '#ffc9dc' } }, 68],
    ['cute-bubble', '말풍선', { font: F.round, bold: true, color: '#222222', bgColor: '#ffffff', bgOpacity: 1, box: { shape: 'speech' } }, 60],
    ['cute-bubble-y', '톡 말풍선', { font: F.round, bold: true, color: '#3b2f00', bgColor: '#ffe45c', bgOpacity: 1, box: { shape: 'speech' } }, 60],
    ['cute-flower', '꽃길', { font: F.bom, color: '#ffffff', strokeWidth: 7, strokeColor: '#ff9db8', deco: { kind: 'flowers', color: '#ffc2d4' } }, 96],
    ['cute-star', '별사탕', { font: F.bagel, color: '#fff7b8', strokeWidth: 8, strokeColor: '#6a5acd', stroke2: { color: '#ffffff', width: 4 }, deco: { kind: 'stars', color: '#ffe14d' } }, 84],
    ['cute-soda', '소다', { font: F.kkwa, gradient: { colors: ['#e3fbff', '#7fdcff'], dir: 'down' }, strokeWidth: 8, strokeColor: '#1c7ed6', stroke2: { color: '#ffffff', width: 5 }, motion: { type: 'wave', speed: 0.8 } }, 88],
    ['cute-mint', '민트초코', { font: F.jua, color: '#4a2c1a', strokeWidth: 9, strokeColor: '#a8f0dc', stroke2: { color: '#4a2c1a', width: 4 } }, 84],
    ['cute-crown', '주인공', { font: F.mabeop, bold: false, color: '#ffffff', strokeWidth: 8, strokeColor: '#e8a200', stroke2: { color: '#fff8dc', width: 5 }, deco: { kind: 'crown', color: '#ffd43b' } }, 88],
    ['cute-crayon', '크레용', { font: F.kkoma, color: '#ff6b57', strokeWidth: 6, strokeColor: '#fff7e6', deco: { kind: 'wave', color: '#ffb84d' } }, 96],
    ['cute-hop', '톡톡 튀는', { font: F.mong, color: '#ffffff', strokeWidth: 9, strokeColor: '#51b84a', solid: { color: '#24632a', dx: 0, dy: 4 }, motion: { type: 'hop', speed: 1 } }, 88],
  ]),
  ...group('감성', [
    ['mood-film', '필름 자막', { font: F.batang, color: '#fff8e7', letterSpacing: 3, shadow: true }, 56],
    ['mood-italic', '기울인 명조', { font: F.gowun, italic: true, shadow: true, letterSpacing: 1 }, 72],
    ['mood-lines', '위아래 줄', { font: F.maru, letterSpacing: 4, shadow: true, deco: { kind: 'lines', color: '#ffffff' } }, 64],
    ['mood-quote', '인용구', { font: F.hahm, shadow: true, deco: { kind: 'quotes', color: '#ffd8a8' } }, 64],
    ['mood-pen', '손편지', { font: F.gaeul, color: '#ffffff', shadow: true }, 88],
    ['mood-brush', '붓글씨', { font: F.butpen, bold: true, shadow: true }, 104],
    ['mood-flora', '가느다란 꽃', { font: F.flora, letterSpacing: 2, shadow: true, deco: { kind: 'sparkle', color: '#fff6d6' } }, 88],
    ['mood-diph', '산하엽', { font: F.diph, color: '#eaf4ff', glow: g('#5b8fd6', 0.4, 1), letterSpacing: 2 }, 84],
    ['mood-corner', '모서리 틀', { font: F.pret, letterSpacing: 5, shadow: true, deco: { kind: 'corners', color: '#ffffff' } }, 56],
    ['mood-paper', '종이 메모', { font: F.pen, color: '#3d3427', bgColor: '#fbf3dc', bgOpacity: 0.96, box: { shape: 'tape' } }, 80],
    ['mood-music', '노래 가사', { font: F.eun, shadow: true, color: '#ffffff', deco: { kind: 'notes', color: '#ffe8a3' }, motion: { type: 'bob', speed: 0.6 } }, 80],
    ['mood-minimal', '작고 단정한', { font: F.pret, letterSpacing: 6, shadow: true }, 40],
  ]),
  ...group('입체·화려', [
    ['fancy-gold', '황금', { font: F.black, gradient: { colors: ['#fffbe0', '#ffd84f', '#e09a00'], dir: 'down' }, strokeWidth: 4, strokeColor: '#5a3300', solid: { color: '#3b2000', dx: 2, dy: 5 } }, 112],
    ['fancy-silver', '은빛', { font: F.black, gradient: { colors: ['#ffffff', '#e3e9ef', '#9fadbb'], dir: 'down' }, strokeWidth: 4, strokeColor: '#1f2933', solid: { color: '#0d141b', dx: 2, dy: 5 } }, 112],
    ['fancy-rainbow', '무지개', { font: F.ttwim, gradient: { colors: ['#ff4d4d', '#ffa940', '#ffe94d', '#4ddb7a', '#40a9ff', '#a66bff'], dir: 'right' }, strokeWidth: 8, strokeColor: '#ffffff' }, 96],
    ['fancy-sunset', '노을빛', { font: F.gasoek, gradient: { colors: ['#ffe29a', '#ff8a5c', '#e0487f'], dir: 'down' }, shadow: true }, 112],
    ['fancy-aurora', '오로라', { font: F.wanted, bold: true, gradient: { colors: ['#7df9ff', '#a78bfa', '#ff8ad8'], dir: 'right' }, glow: g('#6f5bff', 0.35, 2) }, 104],
    ['fancy-block-y', '노랑 블록', { font: F.jiugae, color: '#ffe500', solid: { color: '#111111', dx: 6, dy: 6 }, strokeWidth: 3, strokeColor: '#111111' }, 108],
    ['fancy-block-p', '분홍 블록', { font: F.namu, color: '#ffffff', solid: { color: '#ff2f7d', dx: 5, dy: 6 }, strokeWidth: 3, strokeColor: '#ff2f7d' }, 108],
    ['fancy-hollow', '속 빈 글자', { font: F.pret, bold: true, hollow: true, strokeWidth: 2, letterSpacing: 2, strokeColor: '#ffffff' }, 120],
    ['fancy-chrome', '핑크 크롬', { font: F.mulg, bold: true, gradient: { colors: ['#ff9ed0', '#e0408f', '#8e2461'], dir: 'down' }, strokeWidth: 5, strokeColor: '#ffffff', stroke2: { color: '#8e2461', width: 4 } }, 104],
    ['fancy-ice', '얼음', { font: F.kossu, gradient: { colors: ['#ffffff', '#a9ecff', '#3da5e8'], dir: 'down' }, strokeWidth: 5, strokeColor: '#0c4a80', glow: g('#8fe3ff', 0.35, 2) }, 100],
  ]),
  ...group('박스·라벨', [
    ['box-lines', '줄마다 박스', { font: F.pret, bold: true, bgColor: '#000000', bgOpacity: 0.85, box: { shape: 'lines' }, lineHeight: 1.4 }, 56],
    ['box-white', '흰 박스', { font: F.pret, bold: true, color: '#111111', bgColor: '#ffffff', bgOpacity: 1, box: { shape: 'lines' }, lineHeight: 1.4 }, 56],
    ['box-marker', '형광펜', { font: F.pret, bold: true, color: '#ffffff', shadow: true, bgColor: '#ff3d7f', bgOpacity: 0.85, box: { shape: 'under' } }, 64],
    ['box-marker-y', '노랑 형광펜', { font: F.line, bold: true, color: '#1a1a1a', strokeWidth: 6, strokeColor: '#ffffff', bgColor: '#ffe600', bgOpacity: 1, box: { shape: 'under' } }, 64],
    ['box-bar', '뉴스 줄', { font: F.pret, bold: true, bgColor: '#101827', bgOpacity: 0.85, box: { shape: 'bar', line: '#ff3b3b' } }, 56],
    ['box-slant', '스포츠', { font: F.dohyeon, italic: true, bgColor: '#e60033', bgOpacity: 1, box: { shape: 'slant', color2: '#ff7a00' } }, 72],
    ['box-pill', '알약', { font: F.round, bold: true, bgColor: '#5b5bff', bgOpacity: 1, box: { shape: 'pill', color2: '#b14bff' } }, 60],
    ['box-line', '테두리 상자', { font: F.pret, bold: true, shadow: true, box: { shape: 'sharp', line: '#ffffff', lineWidth: 2.5 }, letterSpacing: 3 }, 60],
    ['box-card', '메모 카드', { font: F.round, bold: true, color: '#23304a', bgColor: '#ffffff', bgOpacity: 1, box: { shape: 'card', color2: '#8ec5ff' } }, 60],
    ['box-tape', '노랑 테이프', { font: F.hanna, color: '#1c1c1c', bgColor: '#ffd400', bgOpacity: 1, box: { shape: 'tape' } }, 72],
    ['box-chalk', '칠판', { font: F.bunpil, color: '#f4fff4', bgColor: '#24523f', bgOpacity: 1, box: { shape: 'round', line: '#b98a55', lineWidth: 5 } }, 72],
    ['box-point', '핵심 정리', { font: F.wanted, bold: true, color: '#ffffff', bgColor: '#0f9d76', bgOpacity: 1, box: { shape: 'round' }, deco: { kind: 'corners', color: '#ffe14d' } }, 60],
  ]),
  ...group('레트로', [
    ['retro-dot', '도트 게임', { font: F.dot, bold: true, color: '#ffffff', strokeWidth: 6, strokeColor: '#1a1a40', solid: { color: '#ff3b8d', dx: 4, dy: 4 } }, 80],
    ['retro-screen', '초록 화면', { font: F.neo, color: '#7dff8a', glow: g('#19c53a', 0.3, 2) }, 72],
    ['retro-game', '게임 대화창', { font: F.dot, color: '#ffffff', bgColor: '#101050', bgOpacity: 0.95, box: { shape: 'round', line: '#ffffff', lineWidth: 4 } }, 52],
    ['retro-sign', '옛날 간판', { font: F.euljiro, color: '#fff3d6', strokeWidth: 7, strokeColor: '#b3261e', solid: { color: '#3f0b08', dx: 3, dy: 3 } }, 100],
    ['retro-poster', '낡은 포스터', { font: F.old, color: '#f6e7c1', shadow: true }, 112],
    ['retro-rgb', '흔들린 화면', { font: F.wanted, bold: true, color: '#ffffff', letterSpacing: 1, solid: { color: '#ff0055', dx: 2.6, dy: 0 }, stroke2: { color: '#00d5ff', width: 1.6 } }, 100],
    ['retro-disco', '디스코', { font: F.tuho, gradient: { colors: ['#ffe14d', '#ff5fa2', '#7b5bff'], dir: 'down' }, strokeWidth: 6, strokeColor: '#2a0a4a', stroke2: { color: '#ffd1f0', width: 5 }, motion: { type: 'pulse', speed: 1.2 } }, 108],
    ['retro-typing', '타자기', { font: '"Nanum Gothic Coding", monospace', color: '#222222', bgColor: '#f3efe4', bgOpacity: 1, box: { shape: 'sharp' } }, 52],
  ]),
];
export const TEXT_GROUPS = [...new Set(TEXT_PRESETS.map((p) => p.group))];

/** decorations that must not be left over from an earlier look */
const EXTRAS = ['glow', 'stroke2', 'gradient', 'solid', 'hollow', 'box', 'deco', 'motion'] as const;
/** a text with a new look: keeps its words and whether it is a caption, drops the old look's decorations */
export function restyled(text: TextStyle, style: Partial<TextStyle>): TextStyle {
  const base = { ...text };
  for (const k of EXTRAS) delete base[k];
  return { ...base, ...structuredClone(style), content: text.content, isCaption: text.isCaption };
}
/** what a look leaves unsaid; the same values as a new text, so a picked look matches its picture in the list */
export const PLAIN: Omit<TextStyle, 'content' | 'size' | 'align'> = {
  font: 'Pretendard, "Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif', bold: true, italic: false, color: '#ffffff',
  strokeColor: '#000000', strokeWidth: 0, bgColor: '#000000', bgOpacity: 0, shadow: true, lineHeight: 1.25, letterSpacing: 0,
};
/**
 * the ready-made look on an existing text: nothing of the old look stays (box, colour, font, outline…), alignment does.
 * Basic looks also bring their own letter size, unless `keepSize`; the other groups always keep the text's size.
 */
export function presetText(text: TextStyle, p: TextPreset, keepSize = false): TextStyle {
  const size = keepSize || p.group !== '기본' ? text.size : p.style.size ?? (text.isCaption ? 52 : 72);
  return restyled(text, { ...PLAIN, ...p.style, size });
}

/** short words in variety-show looks, added as texts so the words can be changed */
export const WORD_STICKERS: { text: string; look: string }[] = [
  ['ㅋㅋㅋ', 'show-dance'], ['대박', 'show-double'], ['헐', 'show-shake'], ['꿀팁', 'show-tip'], ['심쿵', 'glow-hearts3d'], ['두둥', 'show-angry'],
  ['짜잔', 'cute-hop'], ['최고', 'cute-crown'], ['인정', 'box-tape'], ['실화?', 'show-yellow'], ['맛있다', 'show-orange'], ['귀여워', 'cute-bunny'],
  ['냐옹', 'cute-cat'], ['사랑해', 'glow-love'], ['고마워', 'cute-flower'], ['축하해', 'fancy-rainbow'], ['화이팅', 'show-block'], ['정답!', 'show-green'],
  ['땡!', 'fancy-block-y'], ['잠깐만', 'show-pop'], ['속닥속닥', 'show-think'], ['시무룩…', 'show-gloom'], ['불금', 'glow-fire'], ['LIVE', 'box-slant'],
  ['STEP 1', 'box-point'], ['중요', 'box-marker-y'], ['Q.', 'cute-bubble-y'], ['A.', 'cute-bubble'], ['구독', 'retro-sign'], ['좋아요', 'cute-candy'], ['GAME OVER', 'retro-dot'], ['다음 화에…', 'mood-film'],
].map(([text, look]) => ({ text, look }));
