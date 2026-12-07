import { Clip, Template, TemplateSlot, Track, TrackKind } from '../model/types';
import { defaultText, makeClip, makeTrack, TEXT_PRESETS } from '../model/defaults';
import { separateOverlaps } from '../model/ops';

// ---------- small DSL for writing templates ----------
type ClipOpts = Partial<Clip>;

function slot(n: number, start: number, dur: number, o: ClipOpts = {}): Clip {
  return makeClip({ slot: n, start, duration: dur, fit: 'fill', ...o });
}
function kenBurns(c: Clip, from = 1, to = 1.15) {
  c.keyframes.scale = [{ t: 0, v: from }, { t: c.duration, v: to }];
  return c;
}
function text(content: string, start: number, dur: number, preset: string, o: { style?: Partial<Clip['text']>; x?: number; y?: number; scale?: number; rotation?: number; inA?: string; outA?: string; inD?: number } = {}): Clip {
  const p = TEXT_PRESETS.find((x) => x.id === preset)!;
  const c = makeClip({ start, duration: dur, text: { ...defaultText(content), ...p.style, ...(o.style ?? {}) } as Clip['text'] });
  c.transform = { x: o.x ?? 0.5, y: o.y ?? 0.5, scale: o.scale ?? 1, rotation: o.rotation ?? 0, opacity: 1 };
  if (o.inA) c.animIn = { type: o.inA, duration: o.inD ?? 0.5 };
  if (o.outA) c.animOut = { type: o.outA, duration: 0.4 };
  return c;
}
function sticker(id: string, start: number, dur: number, x: number, y: number, scale = 1, rotation = 0, kind: 'svg' | 'emoji' = 'svg'): Clip {
  const c = makeClip({ start, duration: dur, sticker: { kind, value: id } });
  c.transform = { x, y, scale, rotation, opacity: 1 };
  c.animIn = { type: 'pop', duration: 0.4 };
  return c;
}
function effect(type: string, start: number, dur: number, strength = 0.7): Clip {
  return makeClip({ start, duration: dur, effect: { type, strength } });
}
function track(kind: TrackKind, clips: Clip[], name?: string): Track {
  const t = makeTrack(kind, name);
  t.clips = clips;
  return t;
}
/** lays slot clips back to back with a transition between each */
function sequence(durs: number[], transition: string | null, td = 0.5, filter: string | null = null, kb = false, startSlot = 1): Clip[] {
  let t = 0;
  return durs.map((d, i) => {
    const c = slot(startSlot + i, t, d);
    if (i > 0 && transition) c.transition = { type: transition, duration: td };
    if (filter) c.filter.preset = filter;
    if (kb) kenBurns(c, i % 2 ? 1.18 : 1, i % 2 ? 1 : 1.18);
    t += d;
    return c;
  });
}

function build(
  id: string, name: string, description: string, tags: string[], w: number, h: number, tracks: Track[],
): Template {
  tracks = separateOverlaps(tracks);
  const slots: TemplateSlot[] = [];
  for (const t of tracks)
    for (const c of t.clips)
      if (c.slot) slots.push({ index: c.slot, kind: t.kind === 'audio' ? 'audio' : 'visual', duration: c.duration, label: c.label ?? `장면 ${c.slot}` });
  slots.sort((a, b) => a.index - b.index);
  return {
    format: 'moa-template', version: 1, id, name, description, author: 'Movie Edit App', builtin: true, createdAt: 0,
    width: w, height: h, fps: 30, background: '#000000', tracks, slots, tags,
  };
}

const V = [1080, 1920] as const;

export function builtinTemplates(): Template[] {
  return [
    build('b-travel', '여행 인트로', '빠른 컷과 큰 제목으로 시작하는 여행 영상', ['여행', '브이로그', '쇼츠'], ...V, [
      track('video', sequence([1.6, 1.4, 1.4, 1.4, 2.2], 'slide-left', 0.35, 'sunset', true), '메인'),
      track('effect', [effect('grain', 0, 8.0, 0.5)]),
      track('sticker', [sticker('pin', 0.4, 2.4, 0.5, 0.33, 0.55), sticker('plane', 5.6, 2.4, 0.72, 0.28, 0.6, -12)]),
      track('text', [
        text('OUR TRIP', 0.3, 2.6, 'title', { y: 0.45, inA: 'zoom-out', outA: 'fade', style: { font: 'Impact, "Arial Black", sans-serif', size: 170 } }),
        text('어디든 함께라면', 0.8, 2.1, 'serif', { y: 0.55, inA: 'fade', outA: 'fade', style: { size: 64 } }),
        text('see you again ✈', 5.6, 2.4, 'plain', { y: 0.78, inA: 'typewriter', inD: 1, style: { size: 70 } }),
      ]),
    ]),
    build('b-daily', '일상 기록', '부드러운 디졸브와 손글씨 자막의 하루 기록', ['일상', '브이로그'], ...V, [
      track('video', sequence([2.5, 2.5, 2.5, 2.5], 'fade', 0.6, 'milk', true), '메인'),
      track('sticker', [sticker('sun', 0.3, 3, 0.8, 0.14, 0.45)]),
      track('text', [
        text('오늘의 기록', 0.2, 3, 'plain', { y: 0.2, inA: 'slide-up', outA: 'fade', style: { font: '"Nanum Pen Script", "Gaegu", cursive', size: 120, bold: false } }),
        text('2026. 12. 07', 0.6, 2.6, 'plain', { y: 0.27, inA: 'fade', style: { size: 44, bold: false } }),
        text('소소하지만 확실한 행복', 5.2, 2.6, 'box', { y: 0.84, inA: 'fade', outA: 'fade' }),
        text('내일도 좋은 하루', 7.6, 2.4, 'box', { y: 0.84, inA: 'fade', outA: 'fade' }),
      ]),
    ]),
    build('b-product', '제품 소개', '신상품을 3장면으로 소개하는 쇼핑용 영상', ['쇼핑', '제품', '광고'], ...V, [
      track('video', sequence([2.5, 2.5, 3], 'zoom-in', 0.4, 'vivid', true), '메인'),
      track('sticker', [sticker('label-new', 0.3, 2.2, 0.74, 0.12, 0.55, 8)]),
      track('text', [
        text('NEW ARRIVAL', 0.2, 2.3, 'title', { y: 0.42, inA: 'pop', outA: 'fade', style: { size: 130 } }),
        text('✔ 가볍고 튼튼해요', 2.6, 2.3, 'pinkbox', { y: 0.72, inA: 'slide-left', outA: 'fade' }),
        text('✔ 매일 쓰기 좋아요', 3.2, 1.7, 'pinkbox', { y: 0.8, inA: 'slide-left', outA: 'fade' }),
        text('지금 만나보세요', 5.2, 2.8, 'yellow', { y: 0.5, inA: 'zoom-out' }),
      ]),
    ]),
    build('b-food', '맛집 리뷰', '예능 자막과 말풍선으로 꾸미는 맛집 영상', ['맛집', '음식', '리뷰'], ...V, [
      track('video', sequence([2, 2, 2, 2.5], 'cover-left', 0.3, 'peach', true), '메인'),
      track('effect', [effect('zoom-pulse', 0, 1, 0.8)]),
      track('sticker', [sticker('bubble-yum', 2.2, 2, 0.68, 0.22, 0.75, 4), sticker('😋', 4.2, 1.8, 0.24, 0.24, 0.6, 0, 'emoji')]),
      track('text', [
        text('여기 진짜 맛집', 0.1, 2, 'yellow', { y: 0.2, inA: 'pop', style: { size: 100 } }),
        text('★★★★★', 6.1, 2.4, 'plain', { y: 0.4, inA: 'zoom-out', style: { color: '#ffd43b', size: 120 } }),
        text('재방문 각!', 6.3, 2.2, 'outline', { y: 0.52, inA: 'pop', style: { size: 90 } }),
      ]),
    ]),
    build('b-birthday', '생일 축하', '풍선과 케이크 스티커로 꾸민 축하 영상', ['생일', '축하', '기념일'], ...V, [
      track('video', sequence([2.2, 2.2, 2.2, 2.8], 'circle', 0.6, 'peach', true), '메인'),
      track('effect', [effect('flash', 0, 0.3, 0.8)]),
      track('sticker', [
        sticker('balloon', 0.2, 9.4, 0.18, 0.18, 0.6, -10), sticker('balloon', 0.4, 9.2, 0.84, 0.15, 0.5, 12),
        sticker('cake', 6.8, 2.6, 0.5, 0.72, 0.7),
      ]),
      track('text', [
        text('HAPPY\nBIRTHDAY', 0.3, 3, 'title', { y: 0.42, inA: 'pop', outA: 'fade', style: { color: '#ffe3ef', strokeWidth: 8, strokeColor: '#ff4d8d', size: 150 } }),
        text('태어나줘서 고마워', 6.8, 2.6, 'serif', { y: 0.5, inA: 'typewriter', inD: 1.2, style: { size: 72 } }),
      ]),
    ]),
    build('b-beforeafter', '비포 / 애프터', '변화 전과 후를 닦아내기 전환으로 비교', ['변신', '비교', '리모델링'], ...V, [
      track('video', [slot(1, 0, 3, { label: '전 (BEFORE)' }), slot(2, 3, 3.5, { label: '후 (AFTER)', transition: { type: 'wipe-right', duration: 0.8 } })], '메인'),
      track('text', [
        text('BEFORE', 0.2, 2.6, 'box', { y: 0.12, inA: 'slide-down', style: { size: 80, bgOpacity: 0.75 } }),
        text('AFTER', 3.6, 2.9, 'pinkbox', { y: 0.12, inA: 'pop', style: { size: 80 } }),
      ]),
      track('sticker', [sticker('sparkle', 4, 2.5, 0.82, 0.3, 0.5)]),
    ]),
    build('b-slideshow', '사진 슬라이드쇼', '사진 6장을 천천히 움직이는 가로 슬라이드쇼', ['사진', '추억', '가로'], 1920, 1080, [
      track('video', sequence([3, 3, 3, 3, 3, 3.5], 'fade', 0.8, 'cinema', true), '메인'),
      track('effect', [effect('letterbox', 0, 18.5, 0.8)]),
      track('text', [
        text('우리의 순간들', 0.4, 2.8, 'serif', { y: 0.5, inA: 'blur', outA: 'fade', inD: 1, style: { size: 96 } }),
        text('Thank you', 15.5, 3, 'serif', { y: 0.5, inA: 'fade', inD: 1, style: { size: 84, italic: true } }),
      ]),
    ]),
    build('b-event', '이벤트 공지', '할인·이벤트를 눈에 띄게 알리는 공지 영상', ['공지', '이벤트', '할인'], ...V, [
      track('video', sequence([3, 4], 'zoom-out', 0.4, 'vivid', true), '메인'),
      track('effect', [effect('shake', 0, 0.5, 0.8), effect('flash', 3, 0.3, 0.6)]),
      track('sticker', [sticker('label-sale', 0.3, 2.6, 0.5, 0.26, 0.85), sticker('burst', 3.4, 3.4, 0.78, 0.2, 0.6)]),
      track('text', [
        text('EVENT', 0.2, 2.8, 'title', { y: 0.45, inA: 'zoom-out', style: { size: 180, color: '#ffe14d', strokeWidth: 10, strokeColor: '#2b2140' } }),
        text('12월 한정 최대 50%', 3.2, 3.6, 'pinkbox', { y: 0.55, inA: 'slide-up', style: { size: 72 } }),
        text('기간: 12.01 ~ 12.31', 3.6, 3.2, 'box', { y: 0.65, inA: 'fade', style: { size: 48 } }),
      ]),
    ]),
    build('b-interview', '인터뷰 자막', '한 장면에 이름표와 자막이 순서대로 나오는 인터뷰', ['인터뷰', '자막', '정보'], ...V, [
      track('video', [slot(1, 0, 10, { label: '인터뷰 영상' })], '메인'),
      track('text', [
        text('홍길동', 0.5, 4, 'pinkbox', { x: 0.28, y: 0.62, inA: 'slide-right', outA: 'fade', style: { size: 56, align: 'left' } }),
        text('카페 대표', 0.8, 3.7, 'box', { x: 0.28, y: 0.68, inA: 'slide-right', outA: 'fade', style: { size: 40, align: 'left' } }),
        text('첫 번째 자막을 입력하세요', 0.5, 3, 'caption', { y: 0.84, style: { isCaption: true } }),
        text('두 번째 자막을 입력하세요', 3.5, 3.2, 'caption', { y: 0.84, style: { isCaption: true } }),
        text('세 번째 자막을 입력하세요', 6.7, 3.3, 'caption', { y: 0.84, style: { isCaption: true } }),
      ]),
    ]),
    build('b-workout', '운동 기록', '강한 비트 느낌의 빠른 컷 운동 영상', ['운동', '헬스', '챌린지'], ...V, [
      track('video', sequence([1, 1, 1, 1, 2.5], null, 0, 'mono'), '메인'),
      track('effect', [effect('zoom-pulse', 0, 4, 0.9), effect('rgb-split', 4, 2.5, 0.6)]),
      track('sticker', [sticker('fire', 4.2, 2.3, 0.5, 0.26, 0.6), sticker('dumbbell', 0.1, 1.8, 0.8, 0.15, 0.4, 20)]),
      track('text', [
        text('DAY 1', 0.1, 3.9, 'title', { y: 0.45, inA: 'pop', style: { font: 'Impact, "Arial Black", sans-serif', size: 200 } }),
        text('NO PAIN NO GAIN', 4.1, 2.4, 'outline', { y: 0.55, inA: 'zoom-out', style: { font: 'Impact, "Arial Black", sans-serif', size: 96 } }),
      ]),
    ]),
    build('b-pet', '우리집 막내', '반려동물 사진에 귀여운 스티커를 더한 영상', ['반려동물', '강아지', '고양이'], ...V, [
      track('video', sequence([2.2, 2.2, 2.2, 2.8], 'zoom-in', 0.5, 'peach', true), '메인'),
      track('effect', [effect('heartbeat', 6.6, 2.8, 0.6)]),
      track('sticker', [sticker('paw', 0.3, 3, 0.2, 0.85, 0.45, -15), sticker('face-love', 6.8, 2.6, 0.78, 0.18, 0.5)]),
      track('text', [
        text('우리집 막내를 소개합니다', 0.2, 3, 'mint', { y: 0.16, inA: 'slide-down', outA: 'fade', style: { size: 62 } }),
        text('사랑해 ♥', 6.8, 2.6, 'plain', { y: 0.5, inA: 'pop', style: { font: '"Nanum Pen Script", cursive', size: 130, color: '#ffe3ef' } }),
      ]),
    ]),
    build('b-recap', '올해 결산', '한 해의 베스트 순간을 모으는 결산 영상', ['결산', '연말', '추억'], ...V, [
      track('video', sequence([1.5, 1.5, 1.5, 1.5, 1.5, 2.5], 'spin', 0.4, 'film'), '메인'),
      track('effect', [effect('vhs', 0, 10, 0.5)]),
      track('sticker', [sticker('stars-trio', 0.2, 2.8, 0.78, 0.2, 0.5), sticker('sparkle', 7.8, 2.2, 0.22, 0.25, 0.45)]),
      track('text', [
        text('2026\nRECAP', 0.2, 2.8, 'title', { y: 0.42, inA: 'blur', outA: 'fade', style: { size: 150, letterSpacing: 6 } }),
        text('BEST MOMENTS', 3.2, 4.2, 'outline', { y: 0.82, inA: 'typewriter', inD: 1, style: { size: 64 } }),
        text('고마웠어, 올해', 7.7, 2.3, 'serif', { y: 0.5, inA: 'fade', style: { size: 80 } }),
      ]),
    ]),
  ];
}
