// Original files that are no longer where the project remembers them: an unplugged disk, a moved or renamed folder.
import { create } from 'zustand';
import { useStore } from '../model/store';
import { usedBy } from '../model/compound';
import { Project } from '../model/types';
import { reloadPreviewMedia } from '../ui/Preview';
import { saveNow } from './persist';
import { baseName } from './util';
import { retryPeaks } from './waveform';

const S = () => useStore.getState();
const allClips = (p: Project) => [...p.tracks, ...Object.values(p.compounds ?? {}).flatMap((d) => d.tracks)].flatMap((t) => t.clips);

export const useMissing = create<{ files: string[]; unplugged: string[] }>(() => ({ files: [], unplugged: [] }));

/** every original (and compatible copy) the project uses; with soundOnly just the files that are listened to */
function filesOf(p: Project, soundOnly: boolean) {
  const clips = allClips(p), used = usedBy(p, clips).media;
  const media = p.media.filter((m) => used.has(m.id));
  if (soundOnly) return media.filter((m) => m.hasAudio || m.kind === 'audio').map((m) => m.playPath || m.path);
  return [...media.flatMap((m) => [m.path, m.playPath]), ...clips.flatMap((c) => (c.sticker?.kind === 'image' ? [c.sticker.value] : []))];
}

async function connect(to: Record<string, string>) {
  if (!Object.keys(to).length || !S().project) return;
  const fix = (p: Project) => {
    for (const m of p.media) { m.playPath = to[m.playPath] ?? m.playPath; m.path = to[m.path] ?? m.path; }
    for (const c of allClips(p)) if (c.sticker?.kind === 'image') c.sticker.value = to[c.sticker.value] ?? c.sticker.value;
  };
  // the undo steps too, so ⌘Z doesn't bring the old places back
  const renew = (p: Project) => { const q = structuredClone(p); fix(q); return q; };
  useStore.setState((s) => ({ past: s.past.map(renew), future: s.future.map(renew) }));
  S().update(fix, false);
  await saveNow();
}

/** looks for the project's files; what is found again is connected by itself. Returns the ones still missing */
export async function checkMissing(soundOnly = false): Promise<string[]> {
  const p = S().project;
  if (!p) return [];
  const r = await window.moa.whereNow(filesOf(p, false));
  if (S().project?.id !== p.id) return [];
  await connect(r.moved);
  const before = useMissing.getState().files;
  useMissing.setState({ files: r.missing, unplugged: r.unplugged });
  // the preview gave up on files that weren't there: let it try again
  if (Object.keys(r.moved).length || before.some((f) => !r.missing.includes(f))) { reloadPreviewMedia(); retryPeaks(); }
  if (!soundOnly) return r.missing;
  const needed = new Set(filesOf(S().project!, true));
  return r.missing.filter((f) => needed.has(f));
}

/** asks for a folder, finds the missing files in it by name and connects them again; returns how many are still missing */
export async function relinkMissing(): Promise<number | null> {
  const files = useMissing.getState().files;
  const found = await window.moa.findInFolder(files);
  if (!found) return null;
  await connect(found);
  const left = (await checkMissing()).length;
  S().showToast(left ? `아직 못 찾은 파일이 ${left}개 있어요` : '파일을 모두 다시 연결했어요');
  return left;
}

/** what is missing and what to do about it */
export function missingText(files: string[], unplugged: string[]) {
  const names = [...new Set(files.map((f) => baseName(f).normalize('NFC')))];
  const what = `원본 파일 ${names.length}개를 찾을 수 없어요 (${names.slice(0, 2).join(', ')}${names.length > 2 ? ' …' : ''}).`;
  return unplugged.length
    ? `외장하드 "${unplugged.join('", "')}"의 연결이 끊겨서 ${what} 외장하드를 맥에 연결하거나, 파일을 옮겼다면 들어 있는 폴더를 골라 주세요.`.replace('맥에', navigator.platform.startsWith('Mac') ? '맥에' : '컴퓨터에')
    : `${what} 옮겼거나 이름을 바꿨다면 들어 있는 폴더를 골라 주세요.`;
}
