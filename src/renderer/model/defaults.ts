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

export const EFFECTS = [
  { id: 'shake', name: '흔들림' },
  { id: 'flash', name: '플래시' },
  { id: 'zoom-pulse', name: '쿵 줌' },
  { id: 'rgb-split', name: 'RGB 분리' },
  { id: 'grain', name: '옛날 필름' },
  { id: 'letterbox', name: '레터박스' },
  { id: 'blur-bg', name: '전체 흐림' },
  { id: 'vhs', name: 'VHS 줄무늬' },
  { id: 'mono-flash', name: '흑백 깜빡' },
  { id: 'heartbeat', name: '심장박동' },
  { id: 'zoom-in', name: '천천히 확대' },
  { id: 'zoom-out', name: '천천히 축소' },
  { id: 'to-mono', name: '점점 흑백' },
  { id: 'from-mono', name: '흑백에서 컬러로' },
  { id: 'fade-black', name: '점점 어둡게' },
  { id: 'rain', name: '비 오는 필름' },
  { id: 'snow', name: '눈 내림' },
  { id: 'light-leak', name: '빛 번짐' },
  { id: 'dreamy', name: '몽환 빛' },
];

export interface TextPreset {
  id: string;
  name: string;
  style: Partial<TextStyle>;
}

export const TEXT_PRESETS: TextPreset[] = [
  { id: 'plain', name: '기본', style: {} },
  { id: 'outline', name: '외곽선', style: { strokeWidth: 8, strokeColor: '#111111', shadow: false } },
  { id: 'yellow', name: '예능 노랑', style: { color: '#ffe14d', strokeWidth: 10, strokeColor: '#1b1b1b', size: 84 } },
  { id: 'box', name: '박스 자막', style: { bgColor: '#000000', bgOpacity: 0.65, shadow: false, size: 54, bold: false } },
  { id: 'pinkbox', name: '핑크 라벨', style: { bgColor: '#ff5c8a', bgOpacity: 1, shadow: false, size: 58 } },
  { id: 'neon', name: '네온', style: { color: '#7dfcff', shadow: true, strokeWidth: 3, strokeColor: '#00b3ff' } },
  { id: 'title', name: '큰 제목', style: { size: 140, letterSpacing: 2 } },
  { id: 'serif', name: '감성 명조', style: { font: '"Noto Serif KR", "Nanum Myeongjo", Georgia, serif', bold: false, size: 76 } },
  { id: 'mint', name: '민트 강조', style: { color: '#0f2b2a', bgColor: '#7ef0d0', bgOpacity: 1, shadow: false, size: 60 } },
  { id: 'caption', name: '자막', style: { size: 52, bold: true, strokeWidth: 6, strokeColor: '#000000', shadow: false } },
];

export const FONTS = [
  { name: '기본 고딕', value: 'Pretendard, "Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif' },
  { name: '명조', value: '"Noto Serif KR", "Nanum Myeongjo", "AppleMyungjo", Batang, Georgia, serif' },
  { name: '둥근', value: '"Jua", "BM JUA", "Arial Rounded MT Bold", "Malgun Gothic", sans-serif' },
  { name: '손글씨', value: '"Nanum Pen Script", "Gaegu", "Comic Sans MS", cursive' },
  { name: '고정폭', value: '"D2Coding", Consolas, "Courier New", monospace' },
  { name: 'Impact', value: 'Impact, "Arial Black", sans-serif' },
];
