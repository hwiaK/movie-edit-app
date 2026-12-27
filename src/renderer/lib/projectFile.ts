// Project files the user keeps outside the app, like a Final Cut library:
// .moa = the edit itself (points to the original videos), archive = a folder with the .moa and copies of all media.
import { useStore } from '../model/store';
import { closeAllCompounds } from './compound';
import { Project } from '../model/types';
import { saveNow } from './persist';
import { baseName, uid } from './util';
import { usedBy } from '../model/compound';
import { defaultText, makeClip, makeTrack, projectDuration } from '../model/defaults';
import { importFiles } from './mediaImport';
import { Clip, Track } from '../model/types';

/**
 * fills in anything a .moa written by another program (e.g. the auto-edit tool) leaves out,
 * so the editor never meets a clip without a filter, position, etc.
 */
export function normalizeProject(p: Partial<Project>): Project {
  const base = makeClip();
  const normTracks = (list: Track[]) => list.map((t) => {
    const nt: Track = { ...makeTrack(t.kind ?? 'video', t.name), ...t, clips: [] };
    nt.clips = (t.clips ?? []).map((c) => {
      const nc: Clip = { ...makeClip(), ...c, id: c.id || uid('c_') };
      nc.transform = { ...base.transform, ...(c.transform ?? {}) };
      nc.filter = { ...base.filter, ...(c.filter ?? {}) };
      nc.crop = { ...base.crop, ...(c.crop ?? {}) };
      nc.keyframes = c.keyframes ?? {};
      if (c.text) nc.text = { ...defaultText(c.text.content ?? ''), ...c.text };
      return nc;
    });
    return nt;
  });
  const tracks = normTracks(p.tracks ?? []);
  if (!tracks.some((t) => t.kind === 'video')) tracks.unshift(makeTrack('video', '메인'));
  // compound clips' contents (also written by other tools, e.g. the original video + its sound)
  const compounds: NonNullable<Project['compounds']> = {};
  for (const [id, d] of Object.entries(p.compounds ?? {})) {
    const ts = normTracks(d.tracks ?? []);
    if (!ts.some((t) => t.kind === 'video')) ts.unshift(makeTrack('video', '메인'));
    compounds[id] = { id, name: d.name || '묶음', tracks: ts, length: d.length > 0 ? d.length : projectDuration({ tracks: ts }) };
  }
  const now = Date.now();
  return {
    background: '#000000', fps: 30, width: 1920, height: 1080, createdAt: now, thumbnail: null,
    ...p, format: 'moa-project', version: 1, id: p.id || uid('p_'), name: p.name || '열어 온 프로젝트',
    tracks, compounds, media: (p.media ?? []).map((m) => ({ ...m, playPath: m.playPath || m.path })), updatedAt: now,
  } as Project;
}

/** media from other programs has no preview picture or compatible copy yet: make them like a normal import does */
async function prepareMedia(p: Project) {
  const todo = p.media.filter((m) => !m.thumb && m.kind !== 'audio' && !m.path.startsWith('data:'));
  for (const m of todo) {
    try {
      const [fresh] = await importFiles([m.path]);
      if (fresh) {
        m.playPath = fresh.playPath;
        m.thumb = fresh.thumb;
        if (!(m.width > 0)) { m.width = fresh.width; m.height = fresh.height; }
        if (!(m.duration > 0)) m.duration = fresh.duration;
      }
    } catch (e) { console.error(e); }
  }
}

const S = () => useStore.getState();

const allClips = (p: Project) => [...p.tracks, ...Object.values(p.compounds ?? {}).flatMap((d) => d.tracks)].flatMap((t) => t.clips);

/** original files the project uses that are no longer where they were */
export async function findMissing(p: Project): Promise<string[]> {
  const used = usedBy(p, allClips(p)).media;
  const files = p.media.filter((m) => used.has(m.id)).flatMap((m) => [m.path, m.playPath]);
  for (const c of allClips(p)) if (c.sticker?.kind === 'image') files.push(c.sticker.value);
  return files.length ? window.moa.missingFiles(files) : [];
}

/** asks for a folder, finds the missing files in it by name and connects them again; returns how many are still missing */
export async function relinkMissing(missing: string[]): Promise<number> {
  const found = await window.moa.findInFolder(missing.map(baseName));
  if (!found || !S().project) return missing.length;
  const now = (f: string) => (missing.includes(f) ? found[baseName(f).toLowerCase()] : undefined);
  S().update((p) => {
    for (const m of p.media) {
      const a = now(m.path), b = now(m.playPath);
      if (a) { if (m.playPath === m.path) m.playPath = a; m.path = a; }
      if (b) m.playPath = b;
    }
    for (const c of allClips(p)) if (c.sticker?.kind === 'image') c.sticker.value = now(c.sticker.value) ?? c.sticker.value;
  });
  await saveNow();
  return missing.filter((f) => !now(f)).length;
}

/** voice effects whose processed file didn't come along with the project are made again */
async function remakeVoices() {
  const p = S().project;
  if (!p) return;
  for (const c of allClips(p)) {
    if (!c.voice || c.voice.file) continue;
    const m = p.media.find((x) => x.id === c.mediaId);
    const file = m ? await window.moa.makeAudioFx(m.playPath, c.voice.preset, c.voice.denoise).catch(() => '') : '';
    S().update((q) => { for (const x of allClips(q)) if (x.id === c.id && x.voice) { if (file) x.voice.file = file; else x.voice = undefined; } }, false);
  }
}

export async function saveProjectFile(archive: boolean) {
  const p = S().project;
  if (!p) return S().showToast('먼저 프로젝트를 열어 주세요');
  closeAllCompounds();
  await saveNow();
  const off = window.moa.onProjectFileProgress((label) => S().setBusy({ label, progress: 0.5 }));
  try {
    if (archive) S().setBusy({ label: '보관함 만드는 중…', progress: 0.1 });
    const out = await window.moa.saveProjectFile(JSON.stringify(useStore.getState().project), p.name, archive);
    if (out) S().showToast(archive ? '영상까지 모두 담아 보관함으로 저장했어요' : '프로젝트 파일로 저장했어요');
  } catch (e) {
    console.error(e);
    S().showToast('저장하지 못했어요: ' + String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '').slice(0, 100));
  } finally {
    off();
    S().setBusy(null);
  }
}

/** opens a .moa (picked, or double-clicked in Finder) as a project in the app */
export async function openProjectFile(file?: string) {
  try {
    if (S().project) await saveNow();
    const r = await window.moa.openProjectFile(file);
    if (!r) return;
    const raw = JSON.parse(r.json) as Project & { savedFrom?: string };
    delete raw.savedFrom;
    const p = normalizeProject(raw);
    await prepareMedia(p);
    S().setBusy(null);
    // already in the app's list? open as its own copy so nothing gets overwritten
    const list = (await window.moa.listProjects()) as { id: string }[];
    if (list.some((x) => x.id === p.id)) p.id = uid('p_');
    p.updatedAt = Date.now();
    S().open(p);
    await remakeVoices();
    await saveNow();
    S().showToast(r.missing ? `열었어요. 찾지 못한 파일 ${r.missing}개는 빈 화면으로 보여요` : '프로젝트 파일을 열었어요');
  } catch (e) {
    console.error(e);
    S().showToast('열지 못했어요: ' + String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '').slice(0, 100));
  }
}
