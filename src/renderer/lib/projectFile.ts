// Project files the user keeps outside the app, like a Final Cut library:
// .moa = the edit itself (points to the original videos), archive = a folder with the .moa and copies of all media.
import { useStore } from '../model/store';
import { Project } from '../model/types';
import { saveNow } from './persist';
import { uid } from './util';

const S = () => useStore.getState();

export async function saveProjectFile(archive: boolean) {
  const p = S().project;
  if (!p) return S().showToast('먼저 프로젝트를 열어 주세요');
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
    const p = JSON.parse(r.json) as Project & { savedFrom?: string };
    delete p.savedFrom;
    // already in the app's list? open as its own copy so nothing gets overwritten
    const list = (await window.moa.listProjects()) as { id: string }[];
    if (list.some((x) => x.id === p.id)) p.id = uid('p_');
    p.updatedAt = Date.now();
    S().open(p);
    await saveNow();
    S().showToast(r.missing ? `열었어요. 찾지 못한 파일 ${r.missing}개는 빈 화면으로 보여요` : '프로젝트 파일을 열었어요');
  } catch (e) {
    console.error(e);
    S().showToast('열지 못했어요: ' + String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '').slice(0, 100));
  }
}
