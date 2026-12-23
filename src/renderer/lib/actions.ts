import { rippleDelete } from './autocut';
import { useStore } from '../model/store';
import { AnimProp, BoardData, Clip, Media, Project } from '../model/types';
import { defaultText, makeClip, projectDuration, TEXT_PRESETS } from '../model/defaults';
import {
  addTrack, carve, cleanupTracks, cutKeys, fillGaps, positionPlace, slideClip, clipForMedia, closeGaps, findClip, followMain, freeTrack, mediaOf, prevAdjacent, removeClip, resolveOverlaps, splitClip, trackEnd, trackFor,
} from '../model/ops';
import { uid } from './util';
import { importFiles } from './mediaImport';
import { aiSpeak, isAiVoice } from './aiVoice';
import { propValue } from '../render/compositor';

const S = () => useStore.getState();

export async function importMedia(paths?: string[]) {
  const picked = paths ?? (await window.moa.openMedia());
  if (!picked.length) return [];
  // subtitle files (.srt/.vtt) become caption clips instead of media, like Final Cut
  const subs = picked.filter((f) => /\.(srt|vtt)$/i.test(f));
  for (const f of subs) {
    try { importCaptionText(await window.moa.readCaptions(f), f.split(/[\\/]/).pop()); } catch (e) { console.error(e); S().showToast('자막 파일을 읽지 못했어요'); }
  }
  const list = picked.filter((f) => !subs.includes(f));
  if (!list.length) return [];
  const media = await importFiles(list);
  if (media.length) S().update((p) => { p.media.push(...media); });
  return media;
}

/**
 * adds media to the timeline the way users expect:
 * visuals go on the magnetic main track (no gaps) unless dropped on an overlay track or the empty area above it,
 * audio goes on an audio track under the main track.
 */
export function addMediaToTimeline(m: Media, at?: number, trackId?: string, newOverlay = false) {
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
    const main = trackFor(p, 'video');
    const target = newOverlay ? addTrack(p, 'video', '오버레이') : (trackId && p.tracks.find((t) => t.id === trackId && t.kind !== 'audio' && !t.locked)) || main;
    const c = clipForMedia(m, 0);
    if (target === main) {
      // magnetic main track: snap to the nearest cut, never leave a gap
      const want = at ?? time;
      const hit = main.clips.find((x) => want > x.start + 0.05 && want < x.start + x.duration - 0.05);
      let start: number;
      if (hit && at === undefined) {
        splitClip(p, hit.id, want);
        start = want;
      } else if (hit) start = want - hit.start < hit.duration / 2 ? hit.start : hit.start + hit.duration;
      else start = Math.min(want, trackEnd(main));
      c.start = start;
      // before a clip that starts at the same spot (the right half of a split), like Final Cut's insert
      const at0 = main.clips.findIndex((x) => x.start >= c.start - 1e-6);
      main.clips.splice(at0 < 0 ? main.clips.length : at0, 0, c);
      resolveOverlaps(main, c.id);
      closeGaps(main);
      followMain(S().project!, p); // titles over the main track move with their picture
    } else {
      c.start = at ?? time;
      target.clips.push(c);
      resolveOverlaps(target, c.id);
    }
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

export function addBoard(data: BoardData) {
  const { time } = S();
  let id = '';
  S().update((p) => {
    const tr = freeTrack(p, 'text', time, 5);
    const c = makeClip({ start: time, duration: 5, board: data });
    c.animIn = { type: 'fade', duration: 0.4 };
    c.animOut = { type: 'fade', duration: 0.4 };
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

/** ids of the selected clips (multi-selection or the single selected clip) */
export function selectedIds(): string[] {
  const { multi, selectedId } = S();
  return multi.length ? multi : selectedId ? [selectedId] : [];
}

export function deleteSelected(ripple = false) {
  const ids = selectedIds();
  if (!ids.length) return;
  S().update((p) => {
    // remove later clips first so ripple shifts stay correct
    const main = p.tracks.find((t) => t.kind === 'video');
    const found = ids.map((id) => findClip(p, id)).filter(Boolean).sort((a, b) => b!.clip.start - a!.clip.start);
    // other tracks first; then main-track clips take what sits on them along (titles, captions, stickers…) and
    // everything after moves left together, like Final Cut's connected clips: captions stay with their sound
    for (const f of found) if (f!.track !== main) removeClip(p, f!.clip.id, ripple);
    const spans = found.filter((f) => f!.track === main).map((f) => [f!.clip.start, f!.clip.start + f!.clip.duration]);
    for (const [a, b] of spans) rippleDelete(p, a, b);
    if (main) closeGaps(main);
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
    if (f.track === p.tracks.find((t) => t.kind === 'video')) {
      // magnetic main track: the copy goes right after the original and later clips move along
      f.track.clips.splice(f.index + 1, 0, c);
      let end = 0;
      for (const x of f.track.clips) { x.start = end; end += x.duration; }
    } else {
      f.track.clips.push(c);
      resolveOverlaps(f.track, c.id);
    }
    id = c.id;
  });
  if (id) S().select(id);
}

export function copySelected() {
  const { project } = S();
  if (!project) return;
  const clips = selectedIds().map((id) => findClip(project, id)?.clip).filter(Boolean) as Clip[];
  if (!clips.length) return;
  S().setClipboard(structuredClone(clips).sort((a, b) => a.start - b.start));
  // ⌘C also remembers the clip's settings for 속성 붙여넣기 (⌘⇧V), like Final Cut
  const primary = findClip(project, S().selectedId)?.clip ?? clips[0];
  S().setAttrSource(structuredClone(primary));
  S().showToast(clips.length > 1 ? `${clips.length}개 복사했어요` : '복사했어요');
}

export function paste() {
  const { clipboard, time, project } = S();
  if (!clipboard?.length || !project) return;
  const ids: string[] = [];
  const t0 = Math.min(...clipboard.map((c) => c.start));
  S().update((p) => {
    for (const src of clipboard) {
      const c: Clip = structuredClone(src);
      c.id = uid('c_');
      c.start = time + (src.start - t0);
      c.transition = undefined;
      const kind = c.text || c.board ? 'text' : c.sticker ? 'sticker' : c.effect ? 'effect' : mediaOf(p, c)?.kind === 'audio' ? 'audio' : 'video';
      const tr = freeTrack(p, kind, c.start, c.duration);
      tr.clips.push(c);
      resolveOverlaps(tr, c.id);
      ids.push(c.id);
    }
  });
  if (ids.length > 1) S().setMulti(ids); else S().select(ids[0]);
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
    a.voice = f.clip.voice;
    if (f.clip.keyframes.volume) { a.keyframes.volume = f.clip.keyframes.volume; delete f.clip.keyframes.volume; }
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
  if (!f || f.track.kind === 'audio' || !f.clip.mediaId) return S().showToast('뒤쪽 영상 클립을 선택하거나 클립 사이의 ⧉ 버튼을 눌러주세요');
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
function parseCueTime(s: string) {
  // 01:02:03,456 · 01:02:03.456 · 02:03.456 (WebVTT may leave out hours)
  const m = /(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[,.](\d{1,3}))?/.exec(s.trim());
  if (!m) return NaN;
  return (+(m[1] ?? 0)) * 3600 + +m[2] * 60 + +m[3] + (m[4] ? +m[4].padEnd(3, '0') / 1000 : 0);
}

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ', '&lrm;': '', '&rlm;': '' };

/** SRT or WebVTT text → cues (formatting tags removed) */
export function parseCaptions(text: string): { start: number; end: number; text: string }[] {
  const blocks = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split(/\n[ \t]*\n+/);
  const items: { start: number; end: number; text: string }[] = [];
  for (const b of blocks) {
    const lines = b.split('\n').filter((l) => l.trim() !== '');
    const ti = lines.findIndex((l) => l.includes('-->'));
    if (ti < 0) continue; // WEBVTT header, NOTE, STYLE, REGION blocks
    const [a, z] = lines[ti].split('-->');
    const start = parseCueTime(a), end = parseCueTime(z);
    if (!isFinite(start) || !isFinite(end)) continue;
    const body = lines.slice(ti + 1).join('\n')
      .replace(/<[^>]*>/g, '') // <i>, <b>, <font>, <v Name>, <c.yellow>, timestamps
      .replace(/\{\\[^}]*\}/g, '') // {\an8} style codes
      .replace(/&[a-z#0-9]+;/gi, (e) => ENTITIES[e.toLowerCase()] ?? e)
      .trim();
    if (!body) continue;
    items.push({ start, end: Math.max(end, start + 0.2), text: body });
  }
  return items.sort((x, y) => x.start - y.start);
}

/** puts subtitle cues on a new caption track; times are kept as in the file (from the start of the video) */
export function importCaptionText(text: string, fileName?: string) {
  const items = parseCaptions(text);
  if (!items.length) return S().showToast('자막을 찾지 못했어요 (SRT·VTT 파일인지 확인해 주세요)');
  S().update((p) => {
    const tr = addTrack(p, 'text', '자막');
    const preset = TEXT_PRESETS.find((x) => x.id === 'caption')!;
    for (const it of items) {
      const c = makeClip({ start: it.start, duration: it.end - it.start, text: { ...defaultText(it.text), ...preset.style, isCaption: true } });
      c.transform.y = 0.84;
      tr.clips.push(c);
    }
  });
  S().showToast(`${fileName ? fileName + ': ' : ''}자막 ${items.length}개를 불러왔어요`);
}

export async function importSrt() {
  const text = await window.moa.openText('srt');
  if (text) importCaptionText(text);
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

/** CapCut Q/W, Final Cut Option-[ / Option-]: cut away the part of the selected clip before/after the playhead */
export function trimToPlayhead(side: 'left' | 'right') {
  const { project, selectedId, time } = S();
  if (!project) return;
  let f = findClip(project, selectedId);
  if (!f || time <= f.clip.start || time >= f.clip.start + f.clip.duration) {
    const main = project.tracks.find((t) => t.kind === 'video');
    const c = main?.clips.find((x) => time > x.start && time < x.start + x.duration);
    f = c ? findClip(project, c.id) : null;
  }
  if (!f) return S().showToast('재생 위치에 자를 클립이 없어요');
  const id = f.clip.id;
  const before = project;
  S().update((p) => {
    const ff = findClip(p, id)!;
    const c = ff.clip;
    const isMain = ff.track === p.tracks.find((t) => t.kind === 'video');
    const lt = time - c.start;
    if (side === 'left') {
      if (c.mediaId || c.compound) c.in += lt * c.speed;
      c.duration -= lt;
      cutKeys(c, lt);
      c.transition = undefined;
      if (isMain) {
        // magnetic main track: close the gap
        for (const o of ff.track.clips) if (o.start > c.start) o.start -= lt;
      } else c.start = time;
    } else {
      const removed = c.duration - lt;
      c.duration = lt;
      if (isMain) for (const o of ff.track.clips) if (o !== c && o.start > c.start) o.start -= removed;
    }
    if (isMain) followMain(before, p);
  });
  if (side === 'left') S().setTime(findClip(S().project!, id)!.clip.start);
}

/** jump the playhead to the previous/next cut on any track (Up/Down arrows) */
export function jumpToEdit(dir: -1 | 1) {
  const { project, time } = S();
  if (!project) return;
  const pts = new Set<number>([0]);
  for (const t of project.tracks) for (const c of t.clips) { pts.add(c.start); pts.add(c.start + c.duration); }
  const sorted = [...pts].sort((a, b) => a - b);
  const eps = 1e-3;
  const target = dir > 0 ? sorted.find((x) => x > time + eps) : [...sorted].reverse().find((x) => x < time - eps);
  if (target !== undefined) S().setTime(target);
}

export function cutSelected() {
  copySelected();
  deleteSelected();
}

// ---------- Final Cut style editing ----------

/** V: turn the selected clip off/on */
export function toggleDisabled() {
  const ids = selectedIds();
  if (!ids.length) return;
  S().update((p) => { for (const id of ids) { const f = findClip(p, id); if (f) f.clip.disabled = !f.clip.disabled; } });
}

/** Shift+Cmd+B: blade every track at the playhead */
export function bladeAll() {
  const { time } = S();
  S().update((p) => {
    for (const t of p.tracks) {
      if (t.locked) continue;
      const c = t.clips.find((x) => time > x.start + 0.01 && time < x.start + x.duration - 0.01);
      if (c) splitClip(p, c.id, time);
    }
  });
}

/** Shift+Delete: remove the clip but leave its space empty (no ripple) */
export function deleteLeaveGap() {
  const { selectedId } = S();
  if (!selectedId) return;
  S().update((p) => {
    const f = findClip(p, selectedId);
    const main = p.tracks.find((t) => t.kind === 'video');
    if (!f) return;
    if (f.track !== main) return removeClip(p, selectedId, false);
    // the magnetic main track keeps the space with a gap clip
    f.track.clips.splice(f.index, 1);
    fillGaps(main);
  });
  S().select(null);
}

/** E append, W insert, Q connect, D overwrite: put the media selected in the browser into the timeline */
export function editSelectedMedia(mode: 'append' | 'insert' | 'connect' | 'overwrite') {
  const { project, selectedMediaId, time } = S();
  const m = project?.media.find((x) => x.id === selectedMediaId);
  if (!project || !m) return S().showToast('왼쪽 미디어에서 넣을 클립을 먼저 선택하세요');
  if (m.kind === 'audio' || mode === 'connect') {
    // connected clips sit above (or below for audio) the main track at the playhead
    let id = '';
    S().update((p) => {
      const kind = m.kind === 'audio' ? 'audio' : 'video';
      const c = clipForMedia(m, time);
      const main = trackFor(p, 'video');
      const tr = kind === 'audio' ? freeTrack(p, 'audio', time, c.duration) : (p.tracks.find((t) => t.kind === 'video' && t !== main && !t.clips.some((o) => o.start < time + c.duration && o.start + o.duration > time)) ?? addTrack(p, 'video', '오버레이'));
      tr.clips.push(c);
      resolveOverlaps(tr, c.id);
      id = c.id;
    });
    return S().select(id);
  }
  let id = '';
  S().update((p) => {
    const main = trackFor(p, 'video');
    const c = clipForMedia(m, 0);
    if (mode === 'append') c.start = trackEnd(main);
    else if (mode === 'insert') {
      const hit = main.clips.find((x) => time > x.start + 0.01 && time < x.start + x.duration - 0.01);
      if (hit) splitClip(p, hit.id, time);
      c.start = Math.min(time, trackEnd(main));
    } else {
      // overwrite: replace whatever is on the main track from the playhead for the clip's length
      const start = Math.min(time, trackEnd(main));
      const end = start + c.duration;
      carve(main, start, end);
      c.start = start;
      main.clips.push(c);
      sortTrackLocal(main);
      id = c.id;
      return;
    }
    // before a clip that starts at the same spot (the right half of a split), like Final Cut's insert
    const at0 = main.clips.findIndex((x) => x.start >= c.start - 1e-6);
    main.clips.splice(at0 < 0 ? main.clips.length : at0, 0, c);
    resolveOverlaps(main, c.id);
    closeGaps(main);
    followMain(S().project!, p); // titles over the main track move with their picture
    id = c.id;
  });
  S().select(id);
  if (mode === 'append') S().setTime(findClip(S().project!, id)!.clip.start + findClip(S().project!, id)!.clip.duration);
}

function sortTrackLocal(t: { clips: Clip[] }) {
  t.clips.sort((a, b) => a.start - b.start);
}

/** , and . (Shift = 10 frames): nudge the selected clip */
export function nudgeSelected(frames: number) {
  const { selectedId, project, tool } = S();
  if (!selectedId || !project) return;
  const cur = findClip(project, selectedId);
  if (!cur || cur.track.locked) return;
  if (tool === 'position') {
    return S().update((p) => {
      const f = findClip(p, selectedId)!;
      f.clip.start = Math.max(0, f.clip.start + frames / p.fps);
      positionPlace(project, p, [selectedId], true);
    });
  }
  if (cur.track === project.tracks.find((t) => t.kind === 'video')) {
    // magnetic main track: the clip slides between its neighbours, the total length stays the same (like Final Cut)
    const probe = structuredClone(project);
    if (!slideClip(probe, selectedId, frames / project.fps)) {
      return S().showToast(cur.index === 0 ? '맨 앞 클립은 밀 수 없어요' : '옆 클립에 남은 장면이 없어서 더 밀 수 없어요');
    }
    return S().update((p) => { slideClip(p, selectedId, frames / p.fps); followMain(project, p); });
  }
  S().update((p) => {
    const f = findClip(p, selectedId);
    if (!f) return;
    f.clip.start = Math.max(0, f.clip.start + frames / p.fps);
    resolveOverlaps(f.track, selectedId);
  });
}

/** Ctrl+= / Ctrl+-: volume up/down by 1 dB */
export function changeVolumeDb(db: number) {
  const { selectedId } = S();
  if (!selectedId) return;
  S().update((p) => {
    const f = findClip(p, selectedId);
    if (!f) return;
    const v = Math.max(0.001, f.clip.volume) * Math.pow(10, db / 20);
    f.clip.volume = Math.min(2, v < 0.01 ? 0 : v);
  });
  const f = findClip(S().project!, selectedId);
  if (f) S().showToast(`볼륨 ${f.clip.volume > 0 ? (20 * Math.log10(f.clip.volume)).toFixed(0) + ' dB' : '꺼짐'}`);
}

/** /: play just the selected clip */
export function playSelection() {
  const { project, selectedId } = S();
  const f = project && findClip(project, selectedId);
  if (!f) return S().setPlaying(!S().playing);
  S().setPlaying(false);
  S().setTime(f.clip.start);
  S().setPlayUntil(f.clip.start + f.clip.duration);
  S().setPlaying(true);
}

/** L / J pressed repeatedly: faster (J can't play backwards, so it steps back) */
export function shuttle(dir: 1 | -1) {
  const s = S();
  if (dir > 0) {
    if (!s.playing) { s.setPlaying(true); return; }
    s.setPlayRate(Math.min(8, s.playRate * 2));
    s.showToast(`${Math.min(8, s.playRate * 2)}배속`);
  } else {
    s.setPlaying(false);
    s.setTime(Math.max(0, s.time - 1));
  }
}

/** Ctrl+T basic title, Ctrl+Shift+T lower third */
export function addTitle(lowerThird = false) {
  if (!lowerThird) return addText('title', '제목');
  addText('pinkbox', '이름');
  S().update((p) => {
    const f = findClip(p, S().selectedId);
    if (f) { f.clip.transform.x = 0.28; f.clip.transform.y = 0.8; f.clip.animIn = { type: 'slide-right', duration: 0.4 }; }
  });
}

// ---------- basics: replace clip, frame capture, cover, picture background ----------

/** swaps the media of a clip (keeps position, length, effects and animations) */
export async function replaceClipMedia(clipId: string, picked?: Media) {
  const { project } = S();
  const f = project && findClip(project, clipId);
  if (!f || !f.clip.mediaId) return S().showToast('사진이나 영상 클립만 교체할 수 있어요');
  const old = mediaOf(project!, f.clip);
  let m = picked;
  if (!m) {
    const list = await importMedia();
    m = list.find((x) => (old?.kind === 'audio' ? x.kind === 'audio' : x.kind !== 'audio'));
  }
  if (!m) return;
  if ((old?.kind === 'audio') !== (m.kind === 'audio')) return S().showToast('소리는 소리로, 영상·사진은 영상·사진으로 바꿀 수 있어요');
  const media = m;
  S().update((p) => {
    const ff = findClip(p, clipId);
    if (!ff) return;
    const c = ff.clip;
    c.mediaId = media.id;
    c.in = 0;
    c.crop = { l: 0, t: 0, r: 0, b: 0 };
    if (media.kind !== 'image') {
      const maxLen = media.duration / c.speed;
      if (c.duration > maxLen) c.duration = Math.max(0.1, maxLen);
    }
    const main = p.tracks.find((t) => t.kind === 'video');
    if (ff.track === main) closeGaps(main);
  });
  S().showToast('클립을 교체했어요');
}

const stamp = () => {
  const d = new Date();
  const z = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}`;
};

/** saves the frame under the playhead as a PNG picture */
export async function saveFrameAsPhoto() {
  const { captureFrame } = await import('../ui/Preview');
  const data = await captureFrame();
  if (!data) return;
  const name = `${S().project?.name ?? 'frame'}-${stamp()}.png`.replace(/[\\/:*?"<>|]/g, '_');
  const out = await window.moa.saveBinary(name, 'png', data);
  if (out) S().showToast('사진으로 저장했어요');
}

/** uses the frame under the playhead as the video's cover */
export async function setCoverFromFrame() {
  const { captureFrame } = await import('../ui/Preview');
  const data = await captureFrame();
  if (!data) return;
  const path = await window.moa.writeBinary(`cover-${stamp()}.png`, data);
  const [m] = await importFiles([path]);
  if (!m) return;
  S().update((p) => { p.media.push(m); p.cover = m.id; });
  S().showToast('지금 화면을 커버로 정했어요');
}

export async function pickCoverImage() {
  const list = await importMedia();
  const m = list.find((x) => x.kind === 'image');
  if (!m) return list.length ? S().showToast('커버는 사진 파일만 쓸 수 있어요') : undefined;
  S().update((p) => { p.cover = m.id; });
  S().showToast('커버 사진을 정했어요');
}

export async function pickBackgroundImage() {
  const list = await importMedia();
  const m = list.find((x) => x.kind === 'image');
  if (!m) return list.length ? S().showToast('배경은 사진 파일만 쓸 수 있어요') : undefined;
  S().update((p) => { p.background = 'media:' + m.id; });
}

export const VOICE_PRESETS = [
  { id: 'none', name: '원래 목소리' },
  { id: 'high', name: '높은 목소리' },
  { id: 'chipmunk', name: '다람쥐' },
  { id: 'low', name: '낮은 목소리' },
  { id: 'monster', name: '괴물' },
  { id: 'robot', name: '로봇' },
  { id: 'echo', name: '메아리' },
  { id: 'cave', name: '동굴' },
  { id: 'phone', name: '전화기' },
  { id: 'radio', name: '라디오' },
];

/** voice effect and/or noise removal for a clip's sound (processed copy made with ffmpeg) */
export async function setVoice(clipId: string, preset: string, denoise: boolean) {
  const { project } = S();
  const f = project && findClip(project, clipId);
  const m = project && mediaOf(project, f?.clip);
  if (!f || !m || !(m.hasAudio || m.kind === 'audio')) return S().showToast('소리가 있는 클립에만 쓸 수 있어요');
  if (preset === 'none' && !denoise) {
    S().update((p) => { const ff = findClip(p, clipId); if (ff) ff.clip.voice = undefined; });
    return;
  }
  S().setBusy({ label: denoise && preset === 'none' ? '잡음 없애는 중…' : '목소리 바꾸는 중…', progress: 0.5 });
  try {
    const file = await window.moa.makeAudioFx(m.playPath, preset, denoise);
    S().update((p) => { const ff = findClip(p, clipId); if (ff) ff.clip.voice = { preset, denoise, file }; });
  } catch (e) {
    S().showToast('소리 효과를 만들지 못했어요');
    console.error(e);
  } finally {
    S().setBusy(null);
  }
}

/** speed curves: speeds spread evenly over the clip (1 = normal) */
export const SPEED_CURVES: { id: string; name: string; points: number[] }[] = [
  { id: 'none', name: '없음', points: [1, 1] },
  { id: 'montage', name: '몽타주', points: [1, 2.5, 0.5, 0.5, 2.5, 1] },
  { id: 'hero', name: '주인공 등장', points: [1.5, 1.5, 0.3, 0.3, 1.5, 1.5] },
  { id: 'bullet', name: '총알', points: [0.4, 0.4, 3, 3, 0.4, 0.4] },
  { id: 'whoosh', name: '휙 지나가기', points: [1, 1, 4, 1, 1] },
  { id: 'flash', name: '번쩍번쩍', points: [0.5, 3, 0.5, 3, 0.5] },
  { id: 'up', name: '점점 빠르게', points: [0.5, 1, 2, 3.5] },
  { id: 'down', name: '점점 느리게', points: [3.5, 2, 1, 0.5] },
];

export async function setSpeedCurve(clipId: string, presetId: string) {
  const { project } = S();
  const f = project && findClip(project, clipId);
  if (!project || !f) return;
  const c = f.clip;
  const orig = c.curve ?? (c.mediaId ? { preset: 'none', mediaId: c.mediaId, in: c.in, span: c.duration * c.speed } : null);
  const om = orig && project.media.find((m) => m.id === orig.mediaId);
  if (!orig || !om || om.kind !== 'video') return S().showToast('영상 클립에만 쓸 수 있어요');
  const relayout = (p: Project, id: string) => {
    const ff = findClip(p, id);
    if (!ff) return;
    if (ff.track === p.tracks.find((t) => t.kind === 'video')) closeGaps(ff.track);
    else resolveOverlaps(ff.track, id);
  };
  const preset = SPEED_CURVES.find((x) => x.id === presetId);
  if (!preset || presetId === 'none') {
    if (!c.curve) return;
    S().update((p) => {
      const ff = findClip(p, clipId);
      if (!ff) return;
      Object.assign(ff.clip, { mediaId: orig.mediaId, in: orig.in, speed: 1, duration: orig.span, curve: undefined });
      relayout(p, clipId);
    });
    return;
  }
  S().setBusy({ label: '속도 곡선 만드는 중…', progress: 0.5 });
  try {
    const out = await window.moa.makeSpeedCurve(om.playPath, orig.in, orig.in + orig.span, preset.points, project.fps);
    const info = await window.moa.probe(out);
    const nm: Media = { ...om, id: uid('m_'), path: out, playPath: out, name: `${om.name} (${preset.name})`, duration: info.duration };
    S().update((p) => {
      p.media.push(nm);
      const ff = findClip(p, clipId);
      if (!ff) return;
      const fps = p.fps;
      Object.assign(ff.clip, { mediaId: nm.id, in: 0, speed: 1, duration: Math.floor(info.duration * fps) / fps, curve: { ...orig, preset: presetId }, voice: undefined });
      ff.clip.fadeOut = Math.min(ff.clip.fadeOut, ff.clip.duration / 2);
      relayout(p, clipId);
    });
    if (c.voice) S().showToast('속도 곡선을 넣어서 목소리 효과는 꺼졌어요. 다시 골라 주세요');
  } catch (e) {
    console.error(e);
    S().showToast('속도 곡선을 만들지 못했어요');
  } finally {
    S().setBusy(null);
  }
}

/** stabilization: 0 = off, 1..3 = weak / normal / strong */
export async function setStabilize(clipId: string, level: number) {
  const { project } = S();
  const f = project && findClip(project, clipId);
  if (!project || !f) return;
  const c = f.clip;
  const base = c.stab ? { mediaId: c.stab.mediaId, in: c.in + c.stab.offset } : c.mediaId ? { mediaId: c.mediaId, in: c.in } : null;
  const om = base && project.media.find((m) => m.id === base.mediaId);
  if (!base || !om || om.kind !== 'video') return S().showToast('영상 클립에만 쓸 수 있어요');
  if (level <= 0) {
    if (!c.stab) return;
    S().update((p) => { const ff = findClip(p, clipId); if (ff) Object.assign(ff.clip, { mediaId: base.mediaId, in: base.in, stab: undefined }); });
    return;
  }
  const span = c.duration * c.speed;
  const off = window.moa.onProxyProgress((p) => {
    if (p.file === om.playPath) S().setBusy({ label: '손떨림 보정 중… (영상을 두 번 살펴봐요)', progress: p.progress });
  });
  S().setBusy({ label: '손떨림 보정 중… (영상을 두 번 살펴봐요)', progress: 0 });
  try {
    const out = await window.moa.stabilize(om.playPath, base.in, Math.min(om.duration, base.in + span + 0.05), level - 1);
    const info = await window.moa.probe(out);
    const nm: Media = { ...om, id: uid('m_'), path: out, playPath: out, name: om.name + ' (흔들림 보정)', duration: info.duration || span };
    S().update((p) => {
      p.media.push(nm);
      const ff = findClip(p, clipId);
      if (ff) Object.assign(ff.clip, { mediaId: nm.id, in: 0, stab: { level, mediaId: base.mediaId, offset: base.in } });
    });
    S().showToast('흔들림을 줄였어요');
  } catch (e) {
    console.error(e);
    S().showToast('손떨림 보정을 하지 못했어요');
  } finally {
    off();
    S().setBusy(null);
  }
}

/** applies a .cube LUT (camera log -> normal colour) to a video clip; null removes it */
export async function setLut(clipId: string, lut: { id: string; name: string } | null, strength = 1) {
  const { project } = S();
  const f = project && findClip(project, clipId);
  if (!project || !f) return;
  const c = f.clip;
  const base = c.lut ? { mediaId: c.lut.mediaId, in: c.in + c.lut.offset } : c.mediaId ? { mediaId: c.mediaId, in: c.in } : null;
  const om = base && project.media.find((m) => m.id === base.mediaId);
  if (!base || !om || om.kind !== 'video') return S().showToast('영상 클립에만 쓸 수 있어요');
  if (!lut) {
    if (!c.lut) return;
    S().update((p) => { const ff = findClip(p, clipId); if (ff) Object.assign(ff.clip, { mediaId: base.mediaId, in: base.in, lut: undefined }); });
    return;
  }
  const span = c.duration * c.speed;
  const label = `색 바꾸는 중… (${lut.name})`;
  const off = window.moa.onProxyProgress((p) => { if (p.file === om.playPath) S().setBusy({ label, progress: p.progress }); });
  S().setBusy({ label, progress: 0 });
  try {
    // use the original file when there is one: it keeps the camera's full colour depth
    const src = om.path || om.playPath;
    const out = await window.moa.applyLut(src, base.in, Math.min(om.duration, base.in + span + 0.05), lut.id, strength);
    const info = await window.moa.probe(out);
    const nm: Media = { ...om, id: uid('m_'), path: out, playPath: out, name: `${om.name} (${lut.name})`, duration: info.duration || span };
    S().update((p) => {
      p.media.push(nm);
      const ff = findClip(p, clipId);
      if (ff) Object.assign(ff.clip, { mediaId: nm.id, in: 0, lut: { id: lut.id, name: lut.name, strength, mediaId: base.mediaId, offset: base.in } });
    });
  } catch (e) {
    console.error(e);
    S().showToast('LUT를 적용하지 못했어요: ' + String((e as Error).message ?? e).slice(0, 120));
  } finally {
    off();
    S().setBusy(null);
  }
}

/** reads text clips aloud with the computer's own voices and puts the sound on an audio track under them */
export async function speakTextClips(clipIds: string[], voice: string, rate: number) {
  const { project } = S();
  if (!project) return;
  const clips = clipIds.map((id) => findClip(project, id)?.clip).filter((c): c is Clip => !!c?.text?.content.trim());
  if (!clips.length) return S().showToast('읽을 글자가 없어요');
  try {
    for (let i = 0; i < clips.length; i++) {
      S().setBusy({ label: `목소리 만드는 중… ${i + 1}/${clips.length}`, progress: i / clips.length });
      const c = clips[i];
      const file = await synth(c.text!.content, voice, rate, (p, label) => S().setBusy({ label: clips.length > 1 ? `${label} (${i + 1}/${clips.length})` : label, progress: (i + p) / clips.length }));
      const [m] = await importFiles([file]);
      if (!m) continue;
      m.name = '읽어주기: ' + c.text!.content.slice(0, 12);
      S().update((p) => { if (!p.media.some((x) => x.id === m.id)) p.media.push(m); });
      addMediaToTimeline(m, c.start);
    }
    S().showToast(clips.length > 1 ? `글자 ${clips.length}개를 읽어 넣었어요` : '읽어주는 목소리를 넣었어요');
  } catch (e) {
    console.error(e);
    S().showToast(String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '').slice(0, 140));
  } finally {
    S().setBusy(null);
  }
}

/** writes new speech from typed text at the playhead; can also put the words on screen as a caption */
export async function speakNewText(text: string, voice: string, rate: number, withCaption: boolean) {
  const content = text.trim();
  if (!content) return S().showToast('읽을 글을 먼저 써 주세요');
  const at = S().time;
  try {
    S().setBusy({ label: '목소리 만드는 중…', progress: 0.3 });
    const file = await synth(content, voice, rate, (p, label) => S().setBusy({ label, progress: p }));
    const [m] = await importFiles([file]);
    if (!m) throw new Error('만든 목소리를 불러오지 못했어요');
    m.name = '음성: ' + content.slice(0, 12);
    S().update((p) => { if (!p.media.some((x) => x.id === m.id)) p.media.push(m); });
    addMediaToTimeline(m, at);
    if (withCaption) {
      S().update((p) => {
        const dur = Math.max(0.5, m.duration);
        const tr = freeTrack(p, 'text', at, dur);
        const preset = TEXT_PRESETS.find((x) => x.name === '자막') ?? TEXT_PRESETS[0];
        const c = makeClip({ start: at, duration: dur, text: { ...defaultText(content), ...preset.style, isCaption: true } });
        c.transform.y = 0.84;
        tr.clips.push(c);
      });
    }
    S().showToast(withCaption ? '목소리와 자막을 넣었어요' : '목소리를 넣었어요');
  } catch (e) {
    console.error(e);
    S().showToast(String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '').slice(0, 140));
  } finally {
    S().setBusy(null);
  }
}

/** one voice file from text: AI voices run the on-device model, the rest use the computer's own voices */
export async function synth(text: string, voice: string, rate: number, onProgress: (p: number, label: string) => void = () => {}, quality: 'preview' | 'final' = 'final'): Promise<string> {
  if (isAiVoice(voice)) return aiSpeak(text, voice, rate, onProgress, quality);
  return window.moa.ttsSpeak(text.replace(/\n/g, ' '), voice, rate);
}

// ---------- range selection (Final Cut I / O / X) ----------
function mainClipAt(p: Project, t: number) {
  return p.tracks.find((x) => x.kind === 'video')?.clips.find((c) => t >= c.start - 1e-6 && t < c.start + c.duration - 1e-6);
}
/** I: range starts at the playhead (to the end of the clip there, or the old end) */
export function markIn() {
  const { project, time, range } = S();
  if (!project) return;
  const c = mainClipAt(project, time);
  const b = range && range.b > time ? range.b : c ? c.start + c.duration : projectDuration(project);
  S().setRange({ a: time, b });
}
/** O: range ends at the playhead */
export function markOut() {
  const { project, time, range } = S();
  if (!project) return;
  const c = mainClipAt(project, Math.max(0, time - 1e-3));
  const a = range && range.a < time ? range.a : c ? c.start : 0;
  S().setRange({ a, b: time });
}
/** X: the main-track clip under the playhead */
export function markClip() {
  const { project, time } = S();
  if (!project) return;
  const c = mainClipAt(project, time);
  if (c) S().setRange({ a: c.start, b: c.start + c.duration });
}
/** ⌫ with a range: cut that part out of every track and pull the rest left (sound and captions stay in sync) */
export function deleteRange() {
  const { range } = S();
  if (!range) return false;
  S().update((p) => {
    rippleDelete(p, range.a, range.b);
    const main = p.tracks.find((t) => t.kind === 'video');
    if (main) closeGaps(main);
    cleanupTracks(p);
  });
  S().setRange(null);
  S().setTime(range.a);
  S().select(null);
  return true;
}
