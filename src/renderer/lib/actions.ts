import { addLuts } from './luts';
import { afterOf, beforeOf, ridingIds, setTransition, settleTransitions } from '../model/transition';
import { rippleDelete } from './autocut';
import { useStore } from '../model/store';
import { AnimProp, BoardData, Clip, Media, Project, Track } from '../model/types';
import { defaultText, makeClip, projectDuration, TEXT_PRESETS } from '../model/defaults';
import { presetText } from '../model/textLooks';
import {
  addTrack, carve, cleanupTracks, cutKeys, fillGaps, insertMain, positionPlace, setSpeed, settleLength, slideClip, clipForMedia, closeGaps, findClip, followMain, freeTrack, mediaOf, nextAdjacent, prevAdjacent, removeClip, resolveOverlaps, splitClip, trackEnd, trackFor,
} from '../model/ops';
import { photoDuration } from './prefs';
import { baseName, kindFromPath, uid } from './util';
import { usedBy } from '../model/compound';
import { importFiles } from './mediaImport';
import { syncFolder } from './folderSync';
import { aiSpeak, isAiVoice } from './aiVoice';
import { propValue } from '../render/compositor';
import { captureClip } from '../ui/Preview';

const S = () => useStore.getState();

export async function importMedia(paths?: string[]) {
  let picked = paths ?? (await window.moa.openMedia());
  if (!picked.length) return [];
  if (paths) {
    // a dropped folder: its sound recordings are lined up with its videos
    const x = await window.moa.expandPaths(paths);
    if (x.folder) { await syncFolder(x); return []; }
    picked = x.files;
  }
  // subtitle files (.srt/.vtt) become caption clips instead of media, like Final Cut
  // LUT files go to the filter tab
  const cubes = picked.filter((f) => /\.cube$/i.test(f));
  if (cubes.length && (await addLuts(cubes)).length) S().setLeftTab('filter');
  const subs = picked.filter((f) => /\.(srt|vtt)$/i.test(f));
  for (const f of subs) {
    try { importCaptionText(await window.moa.readCaptions(f), f.split(/[\\/]/).pop()); } catch (e) { console.error(e); S().showToast('자막 파일을 읽지 못했어요'); }
  }
  const list = picked.filter((f) => !subs.includes(f) && !cubes.includes(f));
  if (!list.length) return [];
  const media = await importFiles(list);
  if (media.length) {
    S().update((p) => { p.media.push(...media); });
    S().setMediaSel(media.map((m) => m.id)); // ready to go into the timeline together
  }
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
    const c = clipForMedia(m, 0);
    placeVisual(p, c, at, trackId, newOverlay);
    newId = c.id;
  });
  S().select(newId);
}

/** puts a new picture clip on the magnetic main track, or on the layer it was dropped on */
function placeVisual(p: Project, c: Clip, at?: number, trackId?: string, newOverlay = false) {
  const { time } = S();
  const main = trackFor(p, 'video');
  const target = newOverlay ? addTrack(p, 'video', '오버레이') : (trackId && p.tracks.find((t) => t.id === trackId && t.kind !== 'audio' && !t.locked)) || main;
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
}

/** changes what a background clip (or a gap left by the position tool) shows; false when none is selected */
function changeFill(fn: (c: Clip) => void, live = false): boolean {
  const { project, selectedId } = S();
  const f = project && findClip(project, selectedId);
  if (!f || !(f.clip.fill || f.clip.gap)) return false;
  if (blocked([f.clip.id])) return true;
  S().update((p) => { const c = findClip(p, selectedId)!.clip; c.gap = undefined; fn(c); }, !live);
  return true;
}

/** adds an empty screen or a colour / pattern background as a clip, at the playhead or where it was dropped */
export function addFill(fill: string, at?: number, trackId?: string, newOverlay = false) {
  const target = S().project!.tracks.find((t) => (trackId ? t.id === trackId : t.kind === 'video'));
  if (target?.locked && !newOverlay) return S().showToast(LOCKED);
  const c = makeClip({ duration: photoDuration(), fill });
  S().update((p) => placeVisual(p, c, at, trackId, newOverlay));
  S().select(c.id);
}

/** a colour or pattern was picked: the selected background changes, otherwise a new one is added */
export function pickFill(fill: string, live = false) {
  if (!changeFill((c) => { c.fill = fill; }, live)) addFill(fill);
}

/** a photo of the user as a full-screen background: in place of the selected background, or as a new clip */
export async function pickFillPhoto() {
  const id = S().selectedId;
  const list = await importMedia();
  const m = list.find((x) => x.kind === 'image');
  if (!m) return list.length ? S().showToast('배경은 사진 파일만 쓸 수 있어요') : undefined;
  S().select(id);
  if (changeFill((c) => { c.fill = undefined; c.mediaId = m.id; c.fit = 'fill'; })) return;
  const c = { ...clipForMedia(m, 0), fit: 'fill' as const };
  S().update((p) => placeVisual(p, c));
  S().select(c.id);
}

/** the files selected in the media list, in the order they are shown */
export function selectedMedia(): Media[] {
  const { project, mediaSel } = S();
  return project?.media.filter((m) => mediaSel.includes(m.id)) ?? [];
}

/**
 * several files one after another, as one undo step. Pictures and videos follow each other, and so do sounds,
 * both from the same starting point. `put` adds one file at the given time and leaves its clip selected.
 */
function placeInRow(list: Media[], from: number | undefined, put: (m: Media, at: number | undefined, prev: ReturnType<typeof findClip>) => void) {
  const made: string[] = [];
  S().asOneStep(() => {
    const start = from ?? S().time;
    for (const group of [list.filter((m) => m.kind !== 'audio'), list.filter((m) => m.kind === 'audio')]) {
      let at = group[0]?.kind === 'audio' ? start : from;
      let prev: ReturnType<typeof findClip> = null;
      for (const m of group) {
        put(m, at, prev);
        prev = findClip(S().project!, S().selectedId);
        if (!prev) continue;
        made.push(prev.clip.id);
        at = prev.clip.start + prev.clip.duration;
      }
    }
  });
  if (made.length > 1) S().setMulti(made);
}

/** adds several files at once: at the playhead, or where they were dropped */
export function addAllToTimeline(list: Media[], at?: number, track?: Track | null, newOverlay = false) {
  placeInRow(list, at, (m, t, prev) => {
    const fits = !!track && (m.kind === 'audio') === (track.kind === 'audio');
    // the first one dropped above the tracks makes a new layer, the others follow on it
    const over = newOverlay && m.kind !== 'audio';
    addMediaToTimeline(m, t, over && prev ? prev.track.id : fits ? track!.id : undefined, over && !prev);
  });
  if (list.length > 1) S().showToast(`${list.length}개를 타임라인에 넣었어요`);
}

export function addText(presetId = 'plain', content = '텍스트를 입력하세요', asCaption = false) {
  const preset = TEXT_PRESETS.find((x) => x.id === presetId) ?? TEXT_PRESETS[0];
  const { time } = S();
  let id = '';
  S().update((p) => {
    const dur = asCaption ? 2.5 : 3;
    const tr = freeTrack(p, 'text', time, dur);
    const c = makeClip({ start: time, duration: dur, text: { ...defaultText(content), ...(preset.size ? { size: asCaption ? 56 : preset.size } : {}), ...structuredClone(preset.style), isCaption: asCaption } });
    if (asCaption) c.transform.y = 0.84;
    tr.clips.push(c);
    id = c.id;
  });
  S().select(id);
}

/** puts a ready-made look on texts: the given ones, or the selected ones. False when there was no text to change */
export function applyTextPreset(presetId: string, ids?: string[]) {
  const preset = TEXT_PRESETS.find((x) => x.id === presetId), p = S().project;
  if (!preset || !p) return false;
  const list = (ids ?? selectedIds()).filter((id) => findClip(p, id)?.clip.text);
  if (!list.length || blocked(list)) return false;
  S().update((q) => { for (const id of list) { const c = findClip(q, id)?.clip; if (c?.text) c.text = presetText(c.text, preset); } });
  return true;
}
/** every caption gets the ready-made look (size and place stay) */
export function applyTextPresetToCaptions(presetId: string) {
  const p = S().project;
  const ids = p ? p.tracks.flatMap((t) => t.clips).filter((c) => c.text?.isCaption).map((c) => c.id) : [];
  if (!ids.length) return S().showToast('자막이 없어요. 먼저 자막을 만들어 주세요');
  if (applyTextPreset(presetId, ids)) S().showToast(`자막 ${ids.length}개에 모양을 입혔어요`);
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

export function addSticker(kind: 'svg' | 'emoji' | 'image', value: string, loop?: string) {
  if (kind === 'image' && !value.startsWith('data:') && kindFromPath(value) !== 'image') return S().showToast('스티커로는 사진 파일(PNG, JPG 등)만 쓸 수 있어요');
  const { time } = S();
  let id = '';
  S().update((p) => {
    const tr = freeTrack(p, 'sticker', time, 3);
    const c = makeClip({ start: time, duration: 3, sticker: { kind, value } });
    c.animIn = { type: 'pop', duration: 0.4 };
    if (loop) c.loop = { type: loop, speed: 1 };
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
  if (blocked([target.id])) return;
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

const LOCKED = '잠긴 트랙이에요. 트랙 이름 옆의 자물쇠를 풀면 고칠 수 있어요';
const locked = (id: string) => !!findClip(S().project!, id)?.track.locked;
/** true (with a message) when every one of these clips is on a locked track */
function blocked(ids: string[]) {
  if (!ids.length || !ids.every(locked)) return false;
  S().showToast(LOCKED);
  return true;
}

/** clips that lost the neighbour of their transition get their overlapped ends back */
function settleAfterCut(p: Project) {
  const mid = structuredClone(p);
  if (settleTransitions(p)) followMain(mid, p);
}

/** ⌫ with a transition selected takes away only the transition */
export function deletePickedTransition(): boolean {
  const { project, trSel } = S();
  if (!trSel || !findClip(project!, trSel)?.clip.transition) return false;
  applyTransition(null);
  return true;
}

export function deleteSelected(ripple = false) {
  if (deletePickedTransition()) return;
  if (blocked(selectedIds())) return;
  const ids = selectedIds().filter((id) => !locked(id));
  if (!ids.length) return;
  S().update((p) => {
    // a clip that goes takes its transition along: the end it was overlapped with comes back
    const skip = ridingIds(p);
    let back = false;
    for (const id of ids) if (findClip(p, id)?.clip.transition?.lap) { setTransition(p, id, null, { follow: true }); back = true; }
    if (back) followMain(S().project!, p, skip);
    // remove later clips first so ripple shifts stay correct
    const main = p.tracks.find((t) => t.kind === 'video');
    const found = ids.map((id) => findClip(p, id)).filter(Boolean).sort((a, b) => b!.clip.start - a!.clip.start);
    // other tracks first; then main-track clips take what sits on them along (titles, captions, stickers…) and
    // everything after moves left together, like Final Cut's connected clips: captions stay with their sound
    for (const f of found) if (f!.track !== main) removeClip(p, f!.clip.id, ripple);
    const spans = found.filter((f) => f!.track === main).map((f) => [f!.clip.start, f!.clip.start + f!.clip.duration]);
    for (const [a, b] of spans) rippleDelete(p, a, b);
    if (main) closeGaps(main);
    settleAfterCut(p);
  });
  S().select(null);
}

export function duplicateSelected() {
  if (blocked(selectedIds())) return;
  const ids = selectedIds().filter((id) => !locked(id));
  if (!ids.length) return;
  const made: string[] = [];
  S().update((p) => {
    const main = p.tracks.find((t) => t.kind === 'video');
    const src = ids.map((id) => findClip(p, id)!).filter((f) => f && !f.clip.gap).sort((a, b) => a.clip.start - b.clip.start);
    const copy = (c: Clip) => { const n: Clip = structuredClone(c); n.id = uid('c_'); n.transition = undefined; made.push(n.id); return n; };
    // magnetic main track: the copies go right after the last picked clip and everything later moves along
    const mains = src.filter((f) => f.track === main);
    if (main && mains.length) {
      insertMain(p, mains.map((f) => copy(f.clip)), mains[mains.length - 1].clip.start + mains[mains.length - 1].clip.duration);
      followMain(S().project!, p, new Set(made));
    }
    const rest = src.filter((f) => f.track !== main);
    if (rest.length) {
      const from = rest[0].clip.start, len = Math.max(...rest.map((f) => f.clip.start + f.clip.duration)) - from;
      for (const f of rest) {
        const c = copy(f.clip);
        const t = findClip(p, f.clip.id)?.track ?? f.track;
        // next to a copied main clip they stay over it, otherwise they follow the originals
        const host = mains.findIndex((x) => { const o = S().project!.tracks.flatMap((q) => q.clips).find((q) => q.id === x.clip.id)!; return f.clip.start >= o.start - 1e-6 && f.clip.start < o.start + o.duration; });
        const nh = host >= 0 ? findClip(p, made[host])!.clip : null;
        const oh = host >= 0 ? findClip(p, mains[host].clip.id)!.clip : null;
        c.start = nh && oh ? nh.start + (findClip(p, f.clip.id)!.clip.start - oh.start) : f.clip.start + len;
        const free = !t.clips.some((o) => o.start < c.start + c.duration - 1e-4 && o.start + o.duration > c.start + 1e-4);
        if (free || !nh) { t.clips.push(c); resolveOverlaps(t, c.id); } else freeTrack(p, t.kind, c.start, c.duration).clips.push(c);
      }
    }
  });
  if (made.length > 1) S().setMulti(made); else if (made.length) S().select(made[0]);
}

export function copySelected() {
  const { project } = S();
  if (!project) return;
  const clips = selectedIds().map((id) => findClip(project, id)?.clip).filter(Boolean) as Clip[];
  if (!clips.length) return;
  const main = project.tracks.find((t) => t.kind === 'video');
  // the files and compound contents go along, so the clips can also be pasted into another project
  const used = usedBy(project, clips);
  const from = {
    main: clips.filter((c) => main?.clips.includes(c)).map((c) => c.id),
    media: project.media.filter((m) => used.media.has(m.id)),
    compounds: Object.fromEntries(Object.entries(project.compounds ?? {}).filter(([id]) => used.compounds.has(id))),
  };
  S().setClipboard(structuredClone(clips).sort((a, b) => a.start - b.start), structuredClone(from));
  // ⌘C also remembers the clip's settings for 속성 붙여넣기 (⌘⇧V), like Final Cut
  const primary = findClip(project, S().selectedId)?.clip ?? clips[0];
  S().setAttrSource(structuredClone(primary));
  S().showToast(clips.length > 1 ? `${clips.length}개 복사했어요` : '복사했어요');
}

/** ⌘V: clips copied from the main track are inserted into it at the playhead, everything else lands at the playhead */
export function paste() {
  const { clipboard, clipFrom, time, project } = S();
  if (!clipboard?.length || !project) return;
  const ids: string[] = [];
  const t0 = Math.min(...clipboard.map((c) => c.start));
  let end = 0;
  S().update((p) => {
    for (const m of clipFrom?.media ?? []) if (!p.media.some((x) => x.id === m.id)) p.media.push(structuredClone(m));
    for (const [id, d] of Object.entries(clipFrom?.compounds ?? {})) if (!p.compounds?.[id]) p.compounds = { ...(p.compounds ?? {}), [id]: structuredClone(d) };
    const main = trackFor(p, 'video');
    const copy = (src: Clip) => { const c: Clip = structuredClone(src); c.id = uid('c_'); c.transition = undefined; ids.push(c.id); return c; };
    const mains = main.locked ? [] : clipboard.filter((c) => clipFrom?.main.includes(c.id)).map((src) => ({ src, c: copy(src) }));
    if (mains.length) {
      insertMain(p, mains.map((x) => x.c), time);
      followMain(S().project!, p, new Set(ids));
      const last = mains[mains.length - 1].c;
      end = last.start + last.duration;
    }
    const base = mains.length ? mains[0].c.start : time;
    for (const src of clipboard) {
      if (mains.some((x) => x.src === src)) continue;
      const c = copy(src);
      // a title copied together with the clip under it stays over the copy
      const host = mains.find((x) => src.start >= x.src.start - 1e-6 && src.start < x.src.start + x.src.duration - 1e-6);
      c.start = Math.max(0, host ? host.c.start + (src.start - host.src.start) : base + (src.start - t0));
      const kind = c.text || c.board ? 'text' : c.sticker ? 'sticker' : c.effect ? 'effect' : mediaOf(p, c)?.kind === 'audio' ? 'audio' : 'video';
      let tr = freeTrack(p, kind, c.start, c.duration);
      if (tr === main) tr = addTrack(p, 'video', '오버레이'); // a picture that was above the main track stays above it
      tr.clips.push(c);
      resolveOverlaps(tr, c.id);
    }
  });
  if (ids.length > 1) S().setMulti(ids); else S().select(ids[0]);
  if (end) S().setTime(end); // like Final Cut: the next ⌘V goes after this one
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
  if (!project || blocked([clipId])) return;
  const f = findClip(project, clipId);
  const m = mediaOf(project, f?.clip);
  if (!f || !m || m.kind !== 'video') return;
  const label = '거꾸로 재생 만드는 중…';
  const off = window.moa.onProxyProgress((p) => { if (p.file === m.playPath) S().setBusy({ label, progress: p.progress }); });
  S().setBusy({ label, progress: 0 });
  try {
    const srcOut = f.clip.in + f.clip.duration * f.clip.speed;
    const out = await window.moa.makeReverse(m.playPath, f.clip.in, srcOut);
    const rm: Media = { ...m, id: uid('m_'), path: out, playPath: out, name: m.name + ' (거꾸로)', duration: srcOut - f.clip.in };
    const v = f.clip.voice;
    const file = v && await window.moa.makeAudioFx(out, v.preset, v.denoise);
    S().update((p) => {
      p.media.push(rm);
      const c = findClip(p, clipId)?.clip;
      if (!c) return;
      c.mediaId = rm.id;
      c.in = 0;
      // the volume line and the fades belong to the sound: they turn around with it
      if (c.keyframes.volume) c.keyframes.volume = c.keyframes.volume.map((k) => ({ ...k, t: c.duration - k.t })).reverse();
      [c.fadeIn, c.fadeOut] = [c.fadeOut, c.fadeIn];
      if (v && file) c.voice = { ...v, file };
      // colour table, steadying and speed curve are part of the new file now
      c.lut = c.stab = c.curve = undefined;
    });
  } catch (e) {
    console.error(e);
    S().showToast('거꾸로 재생을 만들지 못했어요');
  } finally {
    off();
    S().setBusy(null);
  }
}

/** puts the current picture of a clip into the timeline as a still (freeze frame) */
export async function freezeFrame() {
  const { project, selectedId, time } = S();
  if (!project) return;
  const under = (c: Clip) => time >= c.start - 1e-6 && time < c.start + c.duration;
  const main = project.tracks.find((t) => t.kind === 'video');
  let f = findClip(project, selectedId);
  // the selected clip isn't at the playhead: take the main clip that is
  if (!f || f.track.kind === 'audio' || !(f.clip.mediaId || f.clip.compound) || !under(f.clip)) f = findClip(project, main?.clips.find(under)?.id ?? null);
  if (!f || !(f.clip.mediaId || f.clip.compound)) return S().showToast('멈출 장면이 있는 영상 위로 재생 위치를 옮겨 주세요');
  if (blocked([f.clip.id])) return;
  const id = f.clip.id, onMain = f.track === main;
  const shot = await captureClip(id, time, onMain);
  if (!shot) return;
  const path = await window.moa.writeBinary('freeze.png', shot);
  const [media] = await importFiles([path]);
  if (!media) return;
  media.name = '정지 화면';
  const still = makeClip({ start: time, duration: 2, mediaId: media.id, fit: 'fill' });
  S().update((p) => {
    p.media.push(media);
    if (onMain) {
      insertMain(p, [still], time);
      followMain(S().project!, p, new Set([still.id]));
      return;
    }
    splitClip(p, id, time);
    const ff = findClip(p, id);
    if (!ff) return;
    ff.track.clips.push(still);
    resolveOverlaps(ff.track, still.id);
  });
  S().select(still.id);
}

/** changes a transition with `fn`; titles, captions and other tracks follow when the clips had to be overlapped */
function changeTransitions(fn: (p: Project) => void, record = true) {
  const before = S().project!;
  S().update((p) => {
    const skip = ridingIds(p);
    fn(p);
    followMain(before, p, skip);
  }, record);
}
const lapped = (c: Clip | undefined) => (c?.transition?.lap ? c.transition.lap.a + c.transition.lap.b : 0);

/**
 * the clip after the cut a transition would go to: the cut or transition that is selected, else the start of the
 * selected clip (its end if nothing is before it), else the cut on the main track nearest to the playhead
 */
export function transitionTarget(s: ReturnType<typeof S>): string | null {
  const { project: p, selectedId, trSel, time } = s;
  if (!p) return null;
  if (trSel && findClip(p, trSel)) return trSel;
  const near = (cs: (Clip | null | undefined)[]) => (cs.filter(Boolean) as Clip[]).sort((a, b) => Math.abs(a.start - time) - Math.abs(b.start - time))[0]?.id ?? null;
  const f = findClip(p, selectedId);
  if (f) return prevAdjacent(f.track, f.clip, p.fps) ? f.clip.id : nextAdjacent(f.track, f.clip, p.fps)?.id ?? f.clip.id;
  const main = p.tracks.find((t) => t.kind === 'video');
  return near(main?.clips.filter((c) => prevAdjacent(main, c, p.fps)) ?? []);
}

/** puts a transition across a cut (before clip `at`, or where transitionTarget says): half before the cut, half after it */
export function applyTransition(type: string | null, duration?: number, all = false, at?: string) {
  const { project } = S();
  if (!project) return;
  const f = findClip(project, at ?? transitionTarget(S()));
  const cur = f?.clip.transition;
  // another kind keeps the place and length that were set
  const place = cur && duration === undefined ? { pre: beforeOf(cur), post: afterOf(cur) } : { pre: (duration ?? 0.6) / 2, post: (duration ?? 0.6) / 2 };
  if (all) {
    const { duration: _d, before: _b, lap: _l, ...look } = cur && cur.type === type ? cur : { type: type ?? '', duration: 0 };
    let n = 0;
    changeTransitions((p) => {
      for (const t of p.tracks) {
        if (t.kind !== 'video' || t.locked) continue;
        for (const c of [...t.clips]) if (!c.gap && prevAdjacent(t, c, p.fps) && setTransition(p, c.id, type ? { ...look, ...place } : null, { follow: true }) && lapped(c)) n++;
      }
    });
    return S().showToast(!type ? '전환을 모두 지웠어요' : n ? `모든 클립 사이에 전환을 넣었어요. 남은 영상이 없는 ${n}곳은 두 클립을 겹쳤어요` : '모든 클립 사이에 전환을 넣었어요');
  }
  if (!f || f.track.kind === 'audio' || !(f.clip.mediaId || f.clip.compound || f.clip.fill)) return S().showToast('전환을 넣을 영상과 영상 사이를 골라 주세요');
  if (blocked([f.clip.id])) return;
  if (!prevAdjacent(f.track, f.clip, project.fps)) return S().showToast('바로 앞에 붙어 있는 클립이 있어야 전환을 넣을 수 있어요');
  const id = f.clip.id, was = lapped(f.clip);
  let done = true;
  changeTransitions((p) => { done = setTransition(p, id, type ? { ...(cur?.type === type ? { color: cur.color, fill: cur.fill, dir: cur.dir, soft: cur.soft } : {}), type, sound: cur?.sound, ease: cur?.ease, ...place } : null, { follow: true }); });
  if (type && !done) return S().showToast('클립이 너무 짧아서 전환을 넣을 수 없어요');
  // a selected clip stays selected (its filter or speed may be next); otherwise the new transition shows its settings
  if (at === undefined && !S().selectedId) { if (type) S().selectTransition(id); else S().select(id); }
  const now = lapped(findClip(S().project!, id)?.clip);
  if (type && now > 0 && !was) S().showToast(`영상이 멈추지 않게 두 클립을 ${now.toFixed(1)}초 겹쳤어요 (전환을 빼면 되돌아와요)`);
}

/** from how long before the cut to how long after it the transition runs; `hold` = the side that isn't being changed */
export function setTransitionSpan(id: string, pre: number, post: number, hold?: 'pre' | 'post', record = true) {
  const s = findClip(S().project!, id)?.clip.transition;
  if (!s || blocked([id])) return;
  const { duration: _d, before: _b, lap: _l, ...look } = s;
  // never down to nothing while dragging: that would take the transition away
  const least = 2 / S().project!.fps;
  if (pre + post < least) { if (hold === 'post') pre = least - post; else post = least - pre; }
  changeTransitions((p) => { setTransition(p, id, { ...look, pre, post }, { hold, follow: true }); }, record);
}

/** clips that can wear a filter or a LUT */
const takes = (p: Project, c: Clip | undefined) => !!c && (!!c.compound || !!c.sticker || !!c.fill || (!!c.mediaId && mediaOf(p, c)?.kind !== 'audio'));

/** puts a LUT (.cube) on the selected clips, or on every clip; null takes it off. The strength they have stays */
export async function applyLutFilter(lut: { id: string; name: string } | null, all = false, strength?: number) {
  const { project } = S();
  if (!project) return;
  const ids = (all ? project.tracks.filter((t) => t.kind !== 'audio').flatMap((t) => t.clips).filter((c) => !c.sticker).map((c) => c.id) : selectedIds())
    .filter((id) => takes(project, findClip(project, id)?.clip));
  if (!ids.length) return S().showToast('LUT를 넣을 영상이나 사진을 선택하세요');
  // one put in by an older version is a recoloured copy of the video: back to the original first
  const old = new Map<string, number>();
  for (const id of ids) {
    const was = findClip(project, id)!.clip.lut;
    if (!was) continue;
    old.set(id, was.strength);
    await setLut(id, null);
  }
  S().update((p) => {
    for (const id of ids) {
      const c = findClip(p, id)?.clip;
      if (!c || c.lut) continue; // could not be taken off: a second LUT on top would be wrong
      if (lut) c.filter.lut = { id: lut.id, name: lut.name, strength: strength ?? c.filter.lut?.strength ?? old.get(id) ?? 1 };
      else delete c.filter.lut;
    }
  });
}

export function applyFilterPreset(preset: string | null, all = false) {
  const { project } = S();
  if (!project) return;
  if (all) {
    S().update((p) => {
      for (const t of p.tracks) if (t.kind !== 'audio') for (const c of t.clips) if (!c.sticker && takes(p, c)) c.filter.preset = preset;
    });
    return;
  }
  const ids = selectedIds().filter((id) => takes(project, findClip(project, id)?.clip));
  if (!ids.length) return S().showToast('필터를 넣을 영상이나 사진을 선택하세요');
  S().update((p) => { for (const id of ids) findClip(p, id)!.clip.filter.preset = preset; });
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
  useStore.setState({ keySel: null });
  const { time } = S();
  S().update((p) => {
    const f = findClip(p, clipId);
    if (!f) return;
    const c = f.clip;
    const lt = Math.min(c.duration, Math.max(0, time - c.start));
    const list = c.keyframes[prop] ?? [];
    const i = list.findIndex((k) => Math.abs(k.t - lt) < 1 / p.fps);
    if (i >= 0) {
      const [gone] = list.splice(i, 1);
      if (!list.length) {
        c.transform[prop] = gone.v; // the last one: the clip keeps the look it had there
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
      recorder = null;
      try {
        S().setBusy({ label: '녹음 저장하는 중…', progress: 0.5 });
        const raw = await window.moa.writeBinary('voice.webm', await new Blob(chunks, { type: 'audio/webm' }).arrayBuffer());
        const [m] = await importFiles([await window.moa.toWav(raw)]);
        if (!m) return;
        m.name = `녹음 ${new Date().toLocaleTimeString()}`;
        S().update((p) => { p.media.push(m); });
        addMediaToTimeline(m, recAt);
        S().showToast('녹음을 추가했어요');
      } catch (e) {
        console.error(e);
        S().showToast('녹음을 저장하지 못했어요');
      } finally {
        S().setBusy(null);
      }
    };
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
  if (blocked([f.clip.id])) return;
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
  if (!selectedId || blocked([selectedId])) return;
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
  const list = selectedMedia();
  if (!list.length) return S().showToast('왼쪽 미디어에서 넣을 클립을 먼저 선택하세요');
  placeInRow(list, S().time, (m, at) => editOneMedia(m, mode, at!));
}

function editOneMedia(m: Media, mode: 'append' | 'insert' | 'connect' | 'overwrite', time: number) {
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
  const ids = selectedIds();
  S().update((p) => {
    for (const id of ids) {
      const c = findClip(p, id)?.clip;
      if (!c || !(c.mediaId || c.compound)) continue;
      const v = Math.max(0.001, c.volume) * Math.pow(10, db / 20);
      c.volume = Math.min(2, v < 0.01 ? 0 : v);
    }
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

/** the project with one clip as if it already showed the other file, so what sits on it can be followed */
function asSource(p: Project, clipId: string, inPoint: number, speed: number): Project {
  const q = structuredClone(p);
  const c = findClip(q, clipId)?.clip;
  if (c) { c.in = inPoint; c.speed = speed; }
  return q;
}

/** changes a clip's speed. `live` = while a slider is dragged: always worked out from the state before the drag */
export function setClipSpeed(clipId: string, speed: number, live = false) {
  const before = live ? S().past.at(-1) : S().project;
  if (!before || !findClip(before, clipId)) return;
  const v = Math.max(0.1, Math.min(10, Math.round(speed * 100) / 100));
  S().update((p) => {
    if (live) p.tracks = structuredClone(before.tracks);
    const c = findClip(p, clipId)!.clip;
    if (Math.abs(c.speed - v) < 1e-6) return;
    setSpeed(p, c, v);
    settleLength(before, p, clipId);
  }, !live);
}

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
    // these belong to the old file
    c.lut = c.stab = c.curve = c.voice = undefined;
    delete c.keyframes.volume;
    c.crop = { l: 0, t: 0, r: 0, b: 0 };
    if (media.kind !== 'image') {
      const maxLen = media.duration / c.speed;
      if (c.duration > maxLen) c.duration = Math.max(0.1, maxLen);
    }
    settleLength(asSource(project!, clipId, 0, ff.clip.speed), p, clipId);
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

interface Look { lut: { id: string; name: string; strength: number } | null; stab: number; curve: string }

/**
 * LUT, stabilization and speed curve each make a new copy of the clip's video. They are always made again from the
 * original in the same order (colour, steadying, speed), so any of them can be changed or taken off by itself.
 */
async function setLook(clipId: string, change: Partial<Look>, label: string, fail: string) {
  const { project } = S();
  const f = project && findClip(project, clipId);
  if (!project || !f || blocked([clipId])) return false;
  const c = f.clip;
  // back to the original file, from the outermost copy inwards
  const src = { mediaId: c.mediaId ?? '', in: c.in, span: c.duration * c.speed };
  const have = { lut: false, stab: false, curve: false };
  for (;;) {
    const file = baseName(project.media.find((m) => m.id === src.mediaId)?.playPath ?? '');
    if (c.curve && !have.curve && file.startsWith('curve-')) { have.curve = true; Object.assign(src, { mediaId: c.curve.mediaId, in: c.curve.in, span: c.curve.span }); }
    else if (c.stab && !have.stab && file.startsWith('stab-')) { have.stab = true; src.in += c.stab.offset; src.mediaId = c.stab.mediaId; }
    else if (c.lut && !have.lut && file.startsWith('graded-')) { have.lut = true; src.in += c.lut.offset; src.mediaId = c.lut.mediaId; }
    else break;
  }
  const om = project.media.find((m) => m.id === src.mediaId);
  if (!om || om.kind !== 'video') { S().showToast('영상 클립에만 쓸 수 있어요'); return false; }
  // e.g. a clip cut after a speed curve: what was put in before the curve can't be taken out any more
  if ((change.lut !== undefined && c.lut && !have.lut) || (change.stab !== undefined && c.stab && !have.stab)) {
    S().showToast('속도 곡선을 넣은 뒤에 자른 클립이라 이 설정만 따로 바꿀 수 없어요');
    return false;
  }
  const want: Look = {
    lut: have.lut && c.lut ? { id: c.lut.id, name: c.lut.name, strength: c.lut.strength } : null,
    stab: have.stab && c.stab ? c.stab.level : 0,
    curve: have.curve && c.curve ? c.curve.preset : 'none',
    ...change,
  };
  const curve = SPEED_CURVES.find((x) => x.id === want.curve && x.id !== 'none');
  const off = window.moa.onProxyProgress((p) => S().setBusy({ label, progress: p.progress }));
  S().setBusy({ label, progress: 0 });
  try {
    const made: Media[] = [];
    let m = om, at = src.in;
    let lut: Clip['lut'], stab: Clip['stab'], cv: Clip['curve'];
    const add = async (file: string, name: string) => {
      const info = await window.moa.probe(file);
      m = { ...om, id: uid('m_'), path: file, playPath: file, name, duration: info.duration || src.span };
      made.push(m);
      at = 0;
    };
    if (want.lut) {
      lut = { ...want.lut, mediaId: m.id, offset: at };
      // the original file when there is one: it keeps the camera's full colour depth
      await add(await window.moa.applyLut(m.path || m.playPath, at, Math.min(m.duration, at + src.span + 0.05), want.lut.id, want.lut.strength), `${m.name} (${want.lut.name})`);
    }
    if (want.stab > 0) {
      stab = { level: want.stab, mediaId: m.id, offset: at };
      await add(await window.moa.stabilize(m.playPath, at, Math.min(m.duration, at + src.span + 0.05), want.stab - 1), m.name + ' (흔들림 보정)');
    }
    if (curve) {
      cv = { preset: curve.id, mediaId: m.id, in: at, span: src.span };
      await add(await window.moa.makeSpeedCurve(m.playPath, at, Math.min(m.duration, at + src.span), curve.points, project.fps), `${m.name} (${curve.name})`);
    }
    // a voice effect is made from the file that plays now
    const voice = c.voice && { ...c.voice, file: await window.moa.makeAudioFx(m.playPath, c.voice.preset, c.voice.denoise) };
    S().update((p) => {
      p.media.push(...made);
      const n = findClip(p, clipId)?.clip;
      if (!n) return;
      Object.assign(n, { mediaId: m.id, in: at, lut, stab, curve: cv, voice });
      if (!cv && !have.curve) return;
      // the length changes with the curve
      n.speed = 1;
      n.duration = cv ? Math.floor(m.duration * p.fps) / p.fps : src.span;
      if (n.keyframes.volume) n.keyframes.volume = n.keyframes.volume.map((k) => ({ ...k, t: (k.t * n.duration) / c.duration }));
      n.fadeIn = Math.min(n.fadeIn, n.duration / 2);
      n.fadeOut = Math.min(n.fadeOut, n.duration / 2);
      settleLength(asSource(project, clipId, at, n.duration / c.duration), p, clipId);
    });
    return true;
  } catch (e) {
    console.error(e);
    S().showToast(fail);
    return false;
  } finally {
    off();
    S().setBusy(null);
  }
}

export async function setSpeedCurve(clipId: string, presetId: string) {
  if (presetId === 'none' && !findClip(S().project!, clipId)?.clip.curve) return;
  await setLook(clipId, { curve: presetId }, '속도 곡선 만드는 중…', '속도 곡선을 만들지 못했어요');
}

/** stabilization: 0 = off, 1..3 = weak / normal / strong */
export async function setStabilize(clipId: string, level: number) {
  if (level <= 0 && !findClip(S().project!, clipId)?.clip.stab) return;
  if (await setLook(clipId, { stab: level }, '손떨림 보정 중… (영상을 두 번 살펴봐요)', '손떨림 보정을 하지 못했어요') && level > 0) S().showToast('흔들림을 줄였어요');
}

/** applies a .cube LUT (camera log -> normal colour) to a video clip; null removes it */
export async function setLut(clipId: string, lut: { id: string; name: string } | null, strength = 1) {
  if (!lut && !findClip(S().project!, clipId)?.clip.lut) return;
  await setLook(clipId, { lut: lut && { id: lut.id, name: lut.name, strength } }, lut ? `색 바꾸는 중… (${lut.name})` : 'LUT 빼는 중…', 'LUT를 적용하지 못했어요');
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
    settleAfterCut(p);
    const main = p.tracks.find((t) => t.kind === 'video');
    if (main) closeGaps(main);
    cleanupTracks(p);
  });
  S().setRange(null);
  S().setTime(range.a);
  S().select(null);
  return true;
}
