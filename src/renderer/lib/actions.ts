import { useStore } from '../model/store';
import { AnimProp, Clip, Media, Project } from '../model/types';
import { defaultText, makeClip, projectDuration, TEXT_PRESETS } from '../model/defaults';
import {
  addTrack, clipForMedia, findClip, freeTrack, mediaOf, prevAdjacent, removeClip, resolveOverlaps, splitClip, trackEnd, trackFor,
} from '../model/ops';
import { uid } from './util';
import { importFiles } from './mediaImport';
import { propValue } from '../render/compositor';

const S = () => useStore.getState();

export async function importMedia(paths?: string[]) {
  const list = paths ?? (await window.moa.openMedia());
  if (!list.length) return [];
  const media = await importFiles(list);
  if (media.length) S().update((p) => { p.media.push(...media); });
  return media;
}

/** adds media to the timeline the way users expect: visuals on the main track at the playhead, audio below */
export function addMediaToTimeline(m: Media, at?: number, trackId?: string) {
  const { time } = S();
  let newId = '';
  S().update((p) => {
    if (m.kind === 'audio') {
      const start = at ?? time;
      const tr = trackId ? p.tracks.find((t) => t.id === trackId && t.kind === 'audio') ?? freeTrack(p, 'audio', start, m.duration) : freeTrack(p, 'audio', start, m.duration);
      const c = clipForMedia(m, start);
      tr.clips.push(c);
      resolveOverlaps(tr, c.id);
      newId = c.id;
      return;
    }
    const main = trackFor(p, 'video', trackId);
    let start = at ?? Math.min(time, trackEnd(main));
    // inserting inside an existing clip: split it so the new clip goes in between
    const hit = main.clips.find((c) => start > c.start + 0.05 && start < c.start + c.duration - 0.05);
    if (hit && at === undefined) splitClip(p, hit.id, start);
    else if (hit) start = hit.start + hit.duration;
    const c = clipForMedia(m, start);
    main.clips.push(c);
    resolveOverlaps(main, c.id);
    newId = c.id;
  });
  S().select(newId);
}

export function addText(presetId = 'plain', content = '텍스트를 입력하세요', asCaption = false) {
  const preset = TEXT_PRESETS.find((x) => x.id === presetId) ?? TEXT_PRESETS[0];
  const { time } = S();
  let id = '';
  S().update((p) => {
    const dur = asCaption ? 2.5 : 3;
    const tr = freeTrack(p, 'text', time, dur);
    const c = makeClip({ start: time, duration: dur, text: { ...defaultText(content), ...preset.style, isCaption: asCaption } });
    if (asCaption) c.transform.y = 0.84;
    tr.clips.push(c);
    id = c.id;
  });
  S().select(id);
}

export function addSticker(kind: 'svg' | 'emoji' | 'image', value: string) {
  const { time } = S();
  let id = '';
  S().update((p) => {
    const tr = freeTrack(p, 'sticker', time, 3);
    const c = makeClip({ start: time, duration: 3, sticker: { kind, value } });
    c.animIn = { type: 'pop', duration: 0.4 };
    tr.clips.push(c);
    id = c.id;
  });
  S().select(id);
}

export function addEffect(type: string) {
  const { time } = S();
  let id = '';
  S().update((p) => {
    const tr = freeTrack(p, 'effect', time, 2);
    const c = makeClip({ start: time, duration: 2, effect: { type, strength: 0.7 } });
    tr.clips.push(c);
    id = c.id;
  });
  S().select(id);
}

export function splitAtPlayhead() {
  const { project, selectedId, time } = S();
  if (!project) return;
  let target = selectedId ? findClip(project, selectedId)?.clip : undefined;
  if (!target || time <= target.start || time >= target.start + target.duration) {
    // no selection under the playhead: split the clip on the main track
    const main = project.tracks.find((t) => t.kind === 'video');
    target = main?.clips.find((c) => time > c.start && time < c.start + c.duration);
  }
  if (!target) return S().showToast('재생 위치에 자를 클립이 없어요');
  const id = target.id;
  let newId: string | null = null;
  S().update((p) => { newId = splitClip(p, id, time); });
  if (newId) S().select(newId);
}

export function deleteSelected(ripple = false) {
  const { selectedId } = S();
  if (!selectedId) return;
  S().update((p) => {
    const f = findClip(p, selectedId);
    removeClip(p, selectedId, ripple || (f?.track === p.tracks.find((t) => t.kind === 'video')));
  });
  S().select(null);
}

export function duplicateSelected() {
  const { selectedId } = S();
  if (!selectedId) return;
  let id = '';
  S().update((p) => {
    const f = findClip(p, selectedId);
    if (!f) return;
    const c: Clip = structuredClone(f.clip);
    c.id = uid('c_');
    c.start = f.clip.start + f.clip.duration;
    c.transition = undefined;
    f.track.clips.push(c);
    resolveOverlaps(f.track, c.id);
    id = c.id;
  });
  if (id) S().select(id);
}

export function copySelected() {
  const { project, selectedId } = S();
  const f = project && findClip(project, selectedId);
  if (f) {
    S().setClipboard(structuredClone(f.clip));
    S().showToast('복사했어요');
  }
}

export function paste() {
  const { clipboard, time, project } = S();
  if (!clipboard || !project) return;
  let id = '';
  S().update((p) => {
    const c: Clip = structuredClone(clipboard);
    c.id = uid('c_');
    c.start = time;
    c.transition = undefined;
    const kind = c.text ? 'text' : c.sticker ? 'sticker' : c.effect ? 'effect' : mediaOf(p, c)?.kind === 'audio' ? 'audio' : 'video';
    const tr = freeTrack(p, kind, time, c.duration);
    tr.clips.push(c);
    resolveOverlaps(tr, c.id);
    id = c.id;
  });
  S().select(id);
}

/** separates a video's sound onto an audio track */
export function detachAudio(clipId: string) {
  S().update((p) => {
    const f = findClip(p, clipId);
    const m = mediaOf(p, f?.clip);
    if (!f || !m || !m.hasAudio) return;
    const a = makeClip({
      start: f.clip.start, duration: f.clip.duration, mediaId: m.id, in: f.clip.in, speed: f.clip.speed,
      volume: f.clip.volume, fadeIn: f.clip.fadeIn, fadeOut: f.clip.fadeOut,
    });
    const tr = freeTrack(p, 'audio', a.start, a.duration);
    tr.clips.push(a);
    f.clip.volume = 0;
  });
  S().showToast('소리를 오디오 트랙으로 분리했어요');
}

export async function reverseClip(clipId: string) {
  const { project } = S();
  if (!project) return;
  const f = findClip(project, clipId);
  const m = mediaOf(project, f?.clip);
  if (!f || !m || m.kind !== 'video') return;
  S().setBusy({ label: '거꾸로 재생 만드는 중…', progress: 0.5 });
  try {
    const srcOut = f.clip.in + f.clip.duration * f.clip.speed;
    const out = await window.moa.makeReverse(m.playPath, f.clip.in, srcOut);
    const rm: Media = { ...m, id: uid('m_'), path: out, playPath: out, name: m.name + ' (거꾸로)', duration: srcOut - f.clip.in };
    S().update((p) => {
      p.media.push(rm);
      const ff = findClip(p, clipId);
      if (ff) { ff.clip.mediaId = rm.id; ff.clip.in = 0; }
    });
  } catch (e) {
    S().showToast(String(e));
  } finally {
    S().setBusy(null);
  }
}

/** grabs the current frame of a clip as a still image clip (freeze frame) */
export async function freezeFrame(canvas: HTMLCanvasElement | null) {
  const { project, selectedId, time } = S();
  if (!project || !canvas) return;
  const f = findClip(project, selectedId);
  if (!f || !f.clip.mediaId) return S().showToast('영상 클립을 먼저 선택하세요');
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
  if (!blob) return;
  const path = await window.moa.writeBinary('freeze.png', await blob.arrayBuffer());
  const media: Media = {
    id: uid('m_'), path, playPath: path, name: '정지 화면', kind: 'image', duration: 0,
    width: canvas.width, height: canvas.height, hasAudio: false,
  };
  const id = f.clip.id;
  S().update((p) => {
    p.media.push(media);
    const newRight = splitClip(p, id, time);
    const ff = findClip(p, id)!;
    const still = makeClip({ start: time, duration: 2, mediaId: media.id, fit: 'fill' });
    ff.track.clips.push(still);
    resolveOverlaps(ff.track, still.id);
    void newRight;
  });
}

export function applyTransition(type: string | null, duration = 0.6, all = false) {
  const { project, selectedId } = S();
  if (!project) return;
  if (all) {
    S().update((p) => {
      for (const t of p.tracks) {
        if (t.kind !== 'video') continue;
        for (const c of t.clips) if (prevAdjacent(t, c, p.fps)) c.transition = type ? { type, duration } : undefined;
      }
    });
    return S().showToast(type ? '모든 클립 사이에 전환을 넣었어요' : '전환을 모두 지웠어요');
  }
  const f = findClip(project, selectedId);
  if (!f || f.track.kind !== 'video') return S().showToast('뒤쪽 영상 클립을 선택하거나 클립 사이의 ⧉ 버튼을 눌러주세요');
  if (!prevAdjacent(f.track, f.clip, project.fps)) return S().showToast('바로 앞에 붙어 있는 클립이 있어야 전환을 넣을 수 있어요');
  S().update((p) => {
    const ff = findClip(p, selectedId)!;
    const maxD = Math.min(ff.clip.duration, 2);
    ff.clip.transition = type ? { type, duration: Math.min(duration, maxD) } : undefined;
  });
}

export function applyFilterPreset(preset: string | null, all = false) {
  const { project, selectedId } = S();
  if (!project) return;
  if (all) {
    S().update((p) => {
      for (const t of p.tracks) for (const c of t.clips) if (c.mediaId && mediaOf(p, c)?.kind !== 'audio') c.filter.preset = preset;
    });
    return;
  }
  const f = findClip(project, selectedId);
  if (!f || !(f.clip.mediaId || f.clip.sticker)) return S().showToast('필터를 넣을 영상이나 사진을 선택하세요');
  S().update((p) => { findClip(p, selectedId)!.clip.filter.preset = preset; });
}

/** changes an animatable property; when the clip has keyframes for it, edits/creates the keyframe at the playhead */
export function setAnimProp(clipId: string, prop: AnimProp, value: number, record = true) {
  const { time } = S();
  S().update((p) => {
    const f = findClip(p, clipId);
    if (!f) return;
    const c = f.clip;
    const kfs = c.keyframes[prop];
    if (kfs && kfs.length) {
      const lt = Math.min(c.duration, Math.max(0, time - c.start));
      const ex = kfs.find((k) => Math.abs(k.t - lt) < 1 / p.fps);
      if (ex) ex.v = value;
      else {
        kfs.push({ t: lt, v: value });
        kfs.sort((a, b) => a.t - b.t);
      }
    } else c.transform[prop] = value;
  }, record);
}

export function hasKeyframeAt(c: Clip, prop: AnimProp, lt: number, fps: number) {
  return !!c.keyframes[prop]?.some((k) => Math.abs(k.t - lt) < 1 / fps);
}

export function toggleKeyframe(clipId: string, prop: AnimProp) {
  const { time } = S();
  S().update((p) => {
    const f = findClip(p, clipId);
    if (!f) return;
    const c = f.clip;
    const lt = Math.min(c.duration, Math.max(0, time - c.start));
    const list = c.keyframes[prop] ?? [];
    const i = list.findIndex((k) => Math.abs(k.t - lt) < 1 / p.fps);
    if (i >= 0) {
      list.splice(i, 1);
      if (!list.length) {
        c.transform[prop] = propValue({ ...c, keyframes: { [prop]: [] } } as Clip, prop, lt);
        delete c.keyframes[prop];
      } else c.keyframes[prop] = list;
    } else {
      list.push({ t: lt, v: propValue(c, prop, lt) });
      list.sort((a, b) => a.t - b.t);
      c.keyframes[prop] = list;
    }
  });
}

// ---------- captions ----------
function srtTime(t: number) {
  const ms = Math.round(t * 1000);
  const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000), s = Math.floor((ms % 60000) / 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`;
}
function parseSrtTime(s: string) {
  const m = /(\d+):(\d+):(\d+)[,.](\d+)/.exec(s);
  return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] + +m[4] / 1000 : 0;
}

export async function importSrt() {
  const text = await window.moa.openText('srt');
  if (!text) return;
  const blocks = text.replace(/\r/g, '').split(/\n\n+/);
  const items: { start: number; end: number; text: string }[] = [];
  for (const b of blocks) {
    const lines = b.trim().split('\n');
    const ti = lines.findIndex((l) => l.includes('-->'));
    if (ti < 0) continue;
    const [a, z] = lines[ti].split('-->');
    items.push({ start: parseSrtTime(a), end: parseSrtTime(z), text: lines.slice(ti + 1).join('\n') });
  }
  if (!items.length) return S().showToast('자막을 찾지 못했어요');
  S().update((p) => {
    const tr = addTrack(p, 'text', '자막');
    const preset = TEXT_PRESETS.find((x) => x.id === 'caption')!;
    for (const it of items) {
      const c = makeClip({ start: it.start, duration: Math.max(0.2, it.end - it.start), text: { ...defaultText(it.text), ...preset.style, isCaption: true } });
      c.transform.y = 0.84;
      tr.clips.push(c);
    }
  });
  S().showToast(`자막 ${items.length}개를 불러왔어요`);
}

export async function exportSrt() {
  const { project } = S();
  if (!project) return;
  const caps = project.tracks.flatMap((t) => t.clips.filter((c) => c.text?.isCaption)).sort((a, b) => a.start - b.start);
  if (!caps.length) return S().showToast('내보낼 자막이 없어요');
  const srt = caps.map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.start + c.duration)}\n${c.text!.content}\n`).join('\n');
  if (await window.moa.saveText(project.name + '.srt', 'srt', srt)) S().showToast('자막 파일을 저장했어요');
}

export function applyStyleToAllCaptions(fromId: string) {
  S().update((p) => {
    const src = findClip(p, fromId)?.clip;
    if (!src?.text) return;
    for (const t of p.tracks)
      for (const c of t.clips)
        if (c.text?.isCaption && c !== src) {
          c.text = { ...src.text, content: c.text.content, isCaption: true };
          c.transform = { ...src.transform };
          c.animIn = src.animIn;
          c.animOut = src.animOut;
        }
  });
  S().showToast('모든 자막에 같은 스타일을 적용했어요');
}

// ---------- voice recording ----------
let recorder: MediaRecorder | null = null;
let recStart = 0;
let recAt = 0;
export function isRecording() {
  return !!recorder;
}
export async function toggleRecording(): Promise<boolean> {
  if (recorder) {
    recorder.stop();
    return false;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const chunks: Blob[] = [];
    recorder = new MediaRecorder(stream, { mimeType: 'audio/webm' });
    recAt = S().time;
    recorder.ondataavailable = (e) => chunks.push(e.data);
    recorder.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      const dur = (performance.now() - recStart) / 1000;
      recorder = null;
      const blob = new Blob(chunks, { type: 'audio/webm' });
      const path = await window.moa.writeBinary('voice.webm', await blob.arrayBuffer());
      const m: Media = {
        id: uid('m_'), path, playPath: path, name: `녹음 ${new Date().toLocaleTimeString()}`, kind: 'audio',
        duration: dur, width: 0, height: 0, hasAudio: true,
      };
      S().update((p) => { p.media.push(m); });
      addMediaToTimeline(m, recAt);
      S().showToast('녹음을 추가했어요');
    };
    recStart = performance.now();
    recorder.start();
    return true;
  } catch {
    S().showToast('마이크를 사용할 수 없어요');
    recorder = null;
    return false;
  }
}

export function totalDuration(p: Project | null) {
  return p ? projectDuration(p) : 0;
}
