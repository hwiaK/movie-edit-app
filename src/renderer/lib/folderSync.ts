// A folder with camera videos and separately recorded sound (a mic, a guitar line): every recording is lined up with
// the videos by listening (main/soundSync.ts), the way the auto-edit tool "진휘영상편집" does it. Each video then goes on
// the main track as one compound clip "원본 …" with its recordings inside, so cutting it cuts picture and sound together.
import { useStore } from '../model/store';
import { Clip, CompoundDef, Media, Track } from '../model/types';
import { makeClip, makeProject, makeTrack } from '../model/defaults';
import { closeGaps, trackEnd, trackFor } from '../model/ops';
import { importFiles } from './mediaImport';
import { baseName, uid } from './util';

const S = () => useStore.getState();

export interface SyncSound {
  media: Media;
  /** the video's first moment is this many seconds into the recording */
  offset: number;
  speed: number;
  drift: number;
  /** not heard in the video, but recorded together with one that was (same length): same place */
  together: boolean;
  on: boolean;
}
export interface SyncRow { media: Media; on: boolean; sounds: SyncSound[] }
export interface SyncPlan { rows: SyncRow[]; /** recordings that fit no video */ loose: Media[] }

const GUITAR = /기타|guitar|gtr/i, VOICE = /음성|보이스|목소리|voice|mic|vocal/i;
/** Mac file names keep Korean letters in pieces: put them together before looking at them */
const nameOf = (m: Media) => m.name.normalize('NFC');
const order = (m: Media) => (VOICE.test(nameOf(m)) ? 0 : GUITAR.test(nameOf(m)) ? 2 : 1);
const byName = (a: Media, b: Media) => nameOf(a).localeCompare(nameOf(b), 'ko', { numeric: true });

/** the part of the video a recording covers, in seconds of the video */
export function coverOf(video: Media, s: { media: Media; offset: number; speed: number }): [number, number] {
  return [Math.max(0, -s.offset / s.speed), Math.min(video.duration, (s.media.duration - s.offset) / s.speed)];
}

/** home screen: pick a folder, start a project in the size of its first video, and line everything up */
export async function startFromFolder() {
  const pick = await window.moa.pickFolder();
  if (!pick) return;
  if (!pick.files.length) return S().showToast('폴더 안에 영상이나 소리 파일이 없어요');
  S().open(makeProject(baseName(pick.folder).normalize('NFC')));
  await syncFolder(pick, true);
}

/** brings in a folder's files and finds which recording belongs to which video, and where */
export async function syncFolder(given?: { folder: string; files: string[] }, fresh = false) {
  const pick = given ?? (await window.moa.pickFolder());
  if (!pick) return;
  const files = pick.files.filter((f) => !/\.(srt|vtt)$/i.test(f));
  if (!files.length) return S().showToast('폴더 안에 영상이나 소리 파일이 없어요');
  const projectId = S().project?.id;
  const here = () => !!projectId && S().project?.id === projectId;
  const have = new Map((S().project?.media ?? []).map((m) => [m.path, m]));
  const added = await importFiles(files.filter((f) => !have.has(f)));
  if (!here()) return;
  if (added.length) S().update((p) => { p.media.push(...added); });
  for (const m of added) have.set(m.path, m);
  const list = files.map((f) => have.get(f)).filter((m): m is Media => !!m);
  const videos = list.filter((m) => m.kind === 'video').sort(byName), audios = list.filter((m) => m.kind === 'audio').sort((a, b) => order(a) - order(b) || byName(a, b));
  if (fresh && videos.length) {
    const v = videos[0];
    const info = await window.moa.probe(v.path);
    if (!here()) return;
    S().update((p) => {
      p.width = Math.round(v.width / 2) * 2;
      p.height = Math.round(v.height / 2) * 2;
      p.fps = Math.min(60, Math.max(10, info.fps || 30));
    }, false);
  }
  if (!videos.length || !audios.length) {
    return S().showToast(!list.length ? '가져올 수 있는 파일이 없어요' : videos.length ? '따로 녹음한 소리 파일이 없어서, 싱크 없이 가져오기만 했어요' : '영상이 없어서, 싱크 없이 가져오기만 했어요');
  }
  const heard = videos.filter((v) => v.hasAudio);
  const label = '소리를 듣고 싱크 맞추는 중…';
  S().setBusy({ label, progress: 0 });
  const off = window.moa.onMatchProgress((progress) => S().setBusy({ label, progress }));
  let found: Awaited<ReturnType<typeof window.moa.matchSound>> = [];
  try {
    if (heard.length) found = await window.moa.matchSound(heard.map((m) => m.playPath), audios.map((m) => m.playPath));
  } catch (e) {
    console.error(e);
    return S().showToast('소리를 읽지 못해서, 싱크 없이 가져오기만 했어요');
  } finally {
    off();
    S().setBusy(null);
  }
  if (here()) S().setSyncPlan(makePlan(videos, audios, found.map((m) => ({ ...m, v: heard[m.video], a: audios[m.audio] }))));
}

export function makePlan(videos: Media[], audios: Media[], found: { v: Media; a: Media; offset: number; speed: number; drift: number; ok: boolean }[]): SyncPlan {
  const sure = found.filter((m) => m.ok).filter((m) => { const [a, b] = coverOf(m.v, { media: m.a, offset: m.offset, speed: m.speed }); return b - a > 0.5; });
  const rows: SyncRow[] = videos.map((v) => {
    const mine = sure.filter((m) => m.v === v);
    const sounds: SyncSound[] = [];
    for (const a of audios) {
      const m = mine.find((x) => x.a === a);
      if (m) { sounds.push({ media: a, offset: m.offset, speed: m.speed, drift: m.drift, together: false, on: true }); continue; }
      // e.g. a guitar line the camera can't hear: a recorder makes all its files equally long
      const twin = mine.find((x) => Math.abs(x.a.duration - a.duration) < 0.15 && sure.every((y) => y.a !== a || sure.some((z) => z.a === x.a && z.v === y.v)));
      if (twin) sounds.push({ media: a, offset: twin.offset, speed: twin.speed, drift: twin.drift, together: true, on: true });
    }
    return { media: v, on: true, sounds };
  });
  // one recording ran through several videos: put them in the order they were filmed
  const first = (r: SyncRow) => r.sounds.find((s) => !s.together);
  const shared = audios.some((a) => rows.filter((r) => r.sounds.some((s) => s.media === a && !s.together)).length > 1);
  if (shared && rows.every(first)) rows.sort((x, y) => byName(first(x)!.media, first(y)!.media) || first(x)!.offset - first(y)!.offset);
  return { rows, loose: audios.filter((a) => !rows.some((r) => r.sounds.some((s) => s.media === a))) };
}

/** the video with its recordings as the inside of a compound clip; time 0 = the video's first picture */
function original(row: SyncRow, sounds: SyncSound[], camera: boolean): CompoundDef {
  const v = row.media, main = makeTrack('video', '메인');
  main.clips.push(makeClip({ duration: v.duration, mediaId: v.id, volume: camera ? 1 : 0 }));
  const tracks: Track[] = [main];
  let n = 0;
  const covered: [number, number][] = [];
  for (const s of sounds) {
    const [a, b] = coverOf(v, s);
    const name = VOICE.test(nameOf(s.media)) ? '음성' : GUITAR.test(nameOf(s.media)) ? '기타' : `녹음 ${++n}`;
    const t = makeTrack('audio', name);
    t.clips.push(makeClip({ start: a, duration: b - a, in: Math.max(0, s.offset + a * s.speed), speed: s.speed, mediaId: s.media.id }));
    tracks.push(t);
    if (!s.together) covered.push([a, b]);
  }
  if (!camera && v.hasAudio) {
    // where nothing was recorded the camera's own sound stays, instead of silence
    const t = makeTrack('audio', '카메라 소리');
    let pos = 0;
    for (const [a, b] of [...covered.sort((x, y) => x[0] - y[0]), [v.duration, v.duration] as [number, number]]) {
      if (a - pos > 0.3) t.clips.push(makeClip({ start: pos, duration: a - pos, in: pos, mediaId: v.id, fadeIn: pos > 0 ? 0.02 : 0, fadeOut: a < v.duration ? 0.02 : 0 }));
      pos = Math.max(pos, b);
    }
    if (t.clips.length) tracks.push(t);
  }
  return { id: uid('cp_'), name: `원본 ${nameOf(v)}`, tracks, length: v.duration };
}

/** puts the chosen videos at the end of the main track, each with its recordings; one undo takes it all back */
export function placePlan(plan: SyncPlan, camera: boolean) {
  const rows = plan.rows.filter((r) => r.on);
  let synced = 0;
  const ids: string[] = [];
  let at = 0;
  S().update((p) => {
    const main = trackFor(p, 'video');
    at = trackEnd(main);
    let pos = at;
    for (const r of rows) {
      const sounds = r.sounds.filter((s) => s.on);
      let c: Clip;
      if (sounds.length) {
        const def = original(r, sounds, camera);
        p.compounds = { ...(p.compounds ?? {}), [def.id]: def };
        c = makeClip({ start: pos, duration: def.length, compound: { ref: def.id } });
        synced++;
      } else c = makeClip({ start: pos, duration: r.media.duration, mediaId: r.media.id });
      main.clips.push(c);
      ids.push(c.id);
      pos += c.duration;
    }
    closeGaps(main);
  });
  S().setSyncPlan(null);
  S().setMulti(ids);
  S().setTime(at);
  S().requestFit();
  S().showToast(synced ? `영상 ${synced}개에 녹음한 소리를 맞춰 넣었어요. 더블클릭하면 안을 고칠 수 있어요` : `영상 ${rows.length}개를 넣었어요`);
}
