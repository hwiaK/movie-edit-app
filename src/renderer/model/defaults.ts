import { Clip, FilterSettings, Project, TextStyle, Track, TrackKind } from './types';
import { uid } from '../lib/util';

export const defaultFilter = (): FilterSettings => ({
  preset: null, intensity: 1, brightness: 0, contrast: 0, saturation: 0, temperature: 0, hue: 0, blur: 0, vignette: 0,
});

export const defaultText = (content = '텍스트를 입력하세요'): TextStyle => ({
  content,
  font: 'Pretendard, "Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif',
  size: 72,
  bold: true,
  italic: false,
  color: '#ffffff',
  strokeColor: '#000000',
  strokeWidth: 0,
  bgColor: '#000000',
  bgOpacity: 0,
  shadow: true,
  align: 'center',
  lineHeight: 1.25,
  letterSpacing: 0,
});

export function makeClip(partial: Partial<Clip> = {}): Clip {
  return {
    id: uid('c_'),
    start: 0,
    duration: 3,
    in: 0,
    speed: 1,
    volume: 1,
    fadeIn: 0,
    fadeOut: 0,
    transform: { x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1 },
    fit: 'fit',
    flipH: false,
    flipV: false,
    crop: { l: 0, t: 0, r: 0, b: 0 },
    filter: defaultFilter(),
    keyframes: {},
    ...partial,
  };
}

const TRACK_NAMES: Record<TrackKind, string> = {
  video: '비디오', audio: '오디오', text: '텍스트', sticker: '스티커', effect: '효과',
};

export function makeTrack(kind: TrackKind, name?: string): Track {
  return { id: uid('t_'), kind, name: name ?? TRACK_NAMES[kind], clips: [], muted: false, hidden: false, locked: false };
}

export const ASPECTS = [
  { id: '16:9', label: '16:9 가로 (유튜브)', w: 1920, h: 1080 },
  { id: '9:16', label: '9:16 세로 (쇼츠·릴스)', w: 1080, h: 1920 },
  { id: '1:1', label: '1:1 정사각형', w: 1080, h: 1080 },
  { id: '4:5', label: '4:5 피드', w: 1080, h: 1350 },
  { id: '4:3', label: '4:3 클래식', w: 1440, h: 1080 },
  { id: '21:9', label: '21:9 시네마', w: 2520, h: 1080 },
];

export function makeProject(name = '새 프로젝트', w = 1920, h = 1080): Project {
  const now = Date.now();
  return {
    format: 'moa-project',
    version: 1,
    id: uid('p_'),
    name,
    width: w,
    height: h,
    fps: 30,
    background: '#000000',
    tracks: [makeTrack('video', '메인')],
    media: [],
    createdAt: now,
    updatedAt: now,
    thumbnail: null,
  };
}

export function projectDuration(p: { tracks: Track[] }) {
  let d = 0;
  for (const t of p.tracks) for (const c of t.clips) d = Math.max(d, c.start + c.duration);
  return d;
}

// ---------- looks ----------
export interface FilterPreset {
  id: string;
  name: string;
  values: Partial<Omit<FilterSettings, 'preset' | 'intensity'>> & { sepia?: number; grayscale?: number };
  swatch: string;
}

export const FILTER_PRESETS: FilterPreset[] = [
  { id: 'sunset', name: '노을', values: { temperature: 0.45, saturation: 0.15, contrast: 0.05 }, swatch: 'linear-gradient(135deg,#ff9a5a,#ff5e7e)' },
  { id: 'mint', name: '민트', values: { temperature: -0.25, hue: -8, saturation: -0.1, brightness: 0.05 }, swatch: 'linear-gradient(135deg,#7ef0d0,#3cb7c9)' },
  { id: 'film', name: '필름', values: { sepia: 0.25, contrast: 0.1, saturation: -0.15, vignette: 0.4 }, swatch: 'linear-gradient(135deg,#c9a46a,#6d5a3a)' },
  { id: 'mono', name: '모노', values: { grayscale: 1, contrast: 0.15 }, swatch: 'linear-gradient(135deg,#ddd,#333)' },
  { id: 'vivid', name: '선명', values: { saturation: 0.4, contrast: 0.12 }, swatch: 'linear-gradient(135deg,#ff3d81,#3dd5ff)' },
  { id: 'fade', name: '페이드', values: { contrast: -0.18, brightness: 0.08, saturation: -0.2 }, swatch: 'linear-gradient(135deg,#d9d2e9,#a7b5c9)' },
  { id: 'cinema', name: '시네마', values: { contrast: 0.15, saturation: -0.1, temperature: -0.12, vignette: 0.3 }, swatch: 'linear-gradient(135deg,#1f4e5f,#e08f4f)' },
  { id: 'milk', name: '우유', values: { brightness: 0.1, contrast: -0.1, saturation: -0.15, temperature: 0.1 }, swatch: 'linear-gradient(135deg,#fff8ef,#f1dcc6)' },
  { id: 'neon', name: '네온', values: { hue: 20, saturation: 0.6, contrast: 0.2 }, swatch: 'linear-gradient(135deg,#a100ff,#00ffd5)' },
  { id: 'vintage', name: '빈티지', values: { sepia: 0.5, contrast: -0.05, vignette: 0.5 }, swatch: 'linear-gradient(135deg,#b98d5b,#5b3f2b)' },
  { id: 'cool', name: '쿨톤', values: { temperature: -0.45, saturation: 0.05 }, swatch: 'linear-gradient(135deg,#9fd3ff,#4a6cff)' },
  { id: 'peach', name: '복숭아', values: { temperature: 0.2, hue: -6, brightness: 0.06, saturation: 0.05 }, swatch: 'linear-gradient(135deg,#ffd1c1,#ff8fa3)' },
  { id: 'food', name: '맛있게', values: { temperature: 0.22, saturation: 0.32, contrast: 0.08, brightness: 0.05 }, swatch: 'linear-gradient(135deg,#ffcf70,#e8502e)' },
  { id: 'clear', name: '맑음', values: { brightness: 0.07, contrast: 0.08, saturation: 0.18, temperature: -0.08 }, swatch: 'linear-gradient(135deg,#ffffff,#7cc8ff)' },
  { id: 'forest', name: '숲속', values: { hue: 10, saturation: 0.1, temperature: -0.1, contrast: 0.06 }, swatch: 'linear-gradient(135deg,#b7e08a,#2f6b45)' },
  { id: 'autumn', name: '가을', values: { hue: -12, temperature: 0.3, saturation: 0.12, contrast: 0.05 }, swatch: 'linear-gradient(135deg,#ffb35c,#9c3f1c)' },
  { id: 'winter', name: '겨울', values: { temperature: -0.3, saturation: -0.25, brightness: 0.08 }, swatch: 'linear-gradient(135deg,#ffffff,#9fb8d6)' },
  { id: 'night', name: '밤거리', values: { temperature: -0.22, contrast: 0.22, brightness: -0.08, saturation: 0.2, vignette: 0.35 }, swatch: 'linear-gradient(135deg,#27407a,#0b0f24)' },
  { id: 'pastel', name: '파스텔', values: { brightness: 0.12, contrast: -0.2, saturation: 0.05 }, swatch: 'linear-gradient(135deg,#ffd6ec,#c9e4ff)' },
  { id: 'drama', name: '드라마', values: { contrast: 0.25, saturation: -0.25, vignette: 0.35 }, swatch: 'linear-gradient(135deg,#a89a8a,#2a2a30)' },
  { id: 'mono-soft', name: '부드러운 흑백', values: { grayscale: 1, contrast: -0.12, brightness: 0.08 }, swatch: 'linear-gradient(135deg,#f3f3f3,#8b8b8b)' },
  { id: 'mono-warm', name: '갈색 사진', values: { grayscale: 0.7, sepia: 0.7, contrast: 0.05 }, swatch: 'linear-gradient(135deg,#ead7b5,#6b4a2b)' },
  { id: 'lomo', name: '로모', values: { contrast: 0.25, saturation: 0.3, vignette: 0.7 }, swatch: 'radial-gradient(circle,#ffb84d,#5b1f2f)' },
  { id: 'dawn', name: '새벽', values: { hue: 14, temperature: -0.2, brightness: 0.02, saturation: -0.1, contrast: -0.05 }, swatch: 'linear-gradient(135deg,#c7b8ff,#5670a8)' },
];

export const TRANSITIONS = [
  { id: 'fade', name: '디졸브' },
  { id: 'dip-black', name: '검정 페이드' },
  { id: 'dip-white', name: '흰색 플래시' },
  { id: 'slide-left', name: '밀기' },
  { id: 'cover-left', name: '덮기' },
  { id: 'zoom-in', name: '줌 인' },
  { id: 'zoom-out', name: '줌 아웃' },
  { id: 'wipe-right', name: '닦아내기' },
  { id: 'circle', name: '원형 열기' },
  { id: 'blur', name: '흐림 전환' },
  { id: 'spin', name: '회전' },
  { id: 'heart', name: '하트 열기' },
  { id: 'star', name: '별 열기' },
  { id: 'diamond', name: '마름모 열기' },
  { id: 'clock', name: '시계 방향' },
  { id: 'blinds', name: '블라인드' },
  { id: 'doors', name: '문 열기' },
  { id: 'zoom-through', name: '쑥 들어가기' },
  { id: 'glitch', name: '지지직' },
];

export const ANIMATIONS_IN = [
  { id: 'fade', name: '페이드 인' },
  { id: 'zoom-in', name: '확대' },
  { id: 'zoom-out', name: '축소' },
  { id: 'pop', name: '팝' },
  { id: 'slide-left', name: '왼쪽으로 등장' },
  { id: 'slide-right', name: '오른쪽으로 등장' },
  { id: 'slide-up', name: '위로 등장' },
  { id: 'slide-down', name: '아래로 등장' },
  { id: 'spin', name: '회전 등장' },
  { id: 'blur', name: '흐림 해제' },
  { id: 'typewriter', name: '타자기 (텍스트)' },
  { id: 'letters-pop', name: '한 글자씩 팝' },
  { id: 'letters-up', name: '한 글자씩 위로' },
  { id: 'letters-drop', name: '한 글자씩 뚝' },
  { id: 'letters-spin', name: '한 글자씩 회전' },
  { id: 'letters-fade', name: '한 글자씩 서서히' },
];
export const ANIMATIONS_OUT = [
  { id: 'fade', name: '페이드 아웃' },
  { id: 'zoom-in', name: '확대 퇴장' },
  { id: 'zoom-out', name: '축소 퇴장' },
  { id: 'slide-left', name: '왼쪽으로 퇴장' },
  { id: 'slide-right', name: '오른쪽으로 퇴장' },
  { id: 'slide-up', name: '위로 퇴장' },
  { id: 'slide-down', name: '아래로 퇴장' },
  { id: 'spin', name: '회전 퇴장' },
  { id: 'blur', name: '흐려지기' },
];

export const EFFECTS: { id: string; name: string; group: string }[] = [
  { id: 'hearts-float', name: '떠오르는 하트', group: '꾸미기' },
  { id: 'hearts-burst', name: '하트 팡', group: '꾸미기' },
  { id: 'sparkles', name: '반짝반짝', group: '꾸미기' },
  { id: 'confetti', name: '색종이', group: '꾸미기' },
  { id: 'petals', name: '벚꽃잎', group: '꾸미기' },
  { id: 'bubbles', name: '비눗방울', group: '꾸미기' },
  { id: 'notes', name: '음표', group: '꾸미기' },
  { id: 'gold-dust', name: '금가루', group: '꾸미기' },
  { id: 'fireworks', name: '불꽃놀이', group: '꾸미기' },
  { id: 'shooting-stars', name: '별똥별', group: '꾸미기' },
  { id: 'leaves', name: '낙엽', group: '꾸미기' },
  { id: 'fireflies', name: '반딧불', group: '꾸미기' },
  { id: 'zoom-pulse', name: '쿵 줌', group: '강조' },
  { id: 'punch', name: '한 번 쿵', group: '강조' },
  { id: 'shake', name: '흔들림', group: '강조' },
  { id: 'flash', name: '플래시', group: '강조' },
  { id: 'speed-lines', name: '집중선', group: '강조' },
  { id: 'zoom-blur', name: '확 당기기', group: '강조' },
  { id: 'spotlight', name: '스포트라이트', group: '강조' },
  { id: 'heartbeat', name: '심장박동', group: '강조' },
  { id: 'lightning', name: '번개', group: '강조' },
  { id: 'invert-flash', name: '반전 번쩍', group: '강조' },
  { id: 'mono-flash', name: '흑백 깜빡', group: '강조' },
  { id: 'blink', name: '눈 뜨기', group: '강조' },
  { id: 'light-leak', name: '빛 번짐', group: '빛·날씨' },
  { id: 'dreamy', name: '몽환 빛', group: '빛·날씨' },
  { id: 'bokeh', name: '동글 빛', group: '빛·날씨' },
  { id: 'sunbeam', name: '햇살', group: '빛·날씨' },
  { id: 'rainbow', name: '무지개 빛', group: '빛·날씨' },
  { id: 'neon-frame', name: '네온 테두리', group: '빛·날씨' },
  { id: 'disco', name: '클럽 조명', group: '빛·날씨' },
  { id: 'rain', name: '비 내림', group: '빛·날씨' },
  { id: 'snow', name: '눈 내림', group: '빛·날씨' },
  { id: 'fog', name: '안개', group: '빛·날씨' },
  { id: 'split2', name: '두 칸', group: '화면 나누기' },
  { id: 'split3', name: '세 칸', group: '화면 나누기' },
  { id: 'split4', name: '네 칸', group: '화면 나누기' },
  { id: 'split9', name: '아홉 칸', group: '화면 나누기' },
  { id: 'mirror', name: '거울', group: '화면 나누기' },
  { id: 'kaleido', name: '만화경', group: '화면 나누기' },
  { id: 'grain', name: '옛날 필름', group: '레트로·틀' },
  { id: 'vhs', name: 'VHS 줄무늬', group: '레트로·틀' },
  { id: 'tv', name: '옛날 TV', group: '레트로·틀' },
  { id: 'rec', name: '캠코더', group: '레트로·틀' },
  { id: 'film-frame', name: '필름 틀', group: '레트로·틀' },
  { id: 'polaroid', name: '즉석 사진', group: '레트로·틀' },
  { id: 'rgb-split', name: 'RGB 분리', group: '레트로·틀' },
  { id: 'glitch', name: '지지직', group: '레트로·틀' },
  { id: 'pixel', name: '네모 모자이크', group: '레트로·틀' },
  { id: 'halftone', name: '만화 점', group: '레트로·틀' },
  { id: 'zoom-in', name: '천천히 확대', group: '움직임' },
  { id: 'zoom-out', name: '천천히 축소', group: '움직임' },
  { id: 'float', name: '둥실둥실', group: '움직임' },
  { id: 'swing', name: '갸우뚱', group: '움직임' },
  { id: 'bounce', name: '통통', group: '움직임' },
  { id: 'wobble', name: '물속', group: '움직임' },
  { id: 'spin-in', name: '돌면서 등장', group: '움직임' },
  { id: 'whip', name: '휙 넘기기', group: '움직임' },
  { id: 'letterbox', name: '레터박스', group: '시네마' },
  { id: 'blur-bg', name: '전체 흐림', group: '시네마' },
  { id: 'to-mono', name: '점점 흑백', group: '시네마' },
  { id: 'from-mono', name: '흑백에서 컬러로', group: '시네마' },
  { id: 'fade-black', name: '점점 어둡게', group: '시네마' },
];
export const EFFECT_GROUPS = [...new Set(EFFECTS.map((e) => e.group))];

export { TEXT_PRESETS } from './textLooks';
export type { TextPreset } from './textLooks';

export const FONTS = [
  { name: '기본 고딕', value: 'Pretendard, "Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif' },
  { name: '명조', value: '"Noto Serif KR", "Nanum Myeongjo", "AppleMyungjo", Batang, Georgia, serif' },
  { name: '둥근', value: '"Jua", "BM JUA", "Arial Rounded MT Bold", "Malgun Gothic", sans-serif' },
  { name: '손글씨', value: '"Nanum Pen Script", "Gaegu", "Comic Sans MS", cursive' },
  { name: '고정폭', value: '"D2Coding", Consolas, "Courier New", monospace' },
  { name: 'Impact', value: 'Impact, "Arial Black", sans-serif' },
];
